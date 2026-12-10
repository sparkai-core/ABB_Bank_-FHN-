"""Estimate business logic: load norms and prefs, build snapshots, persist changes."""

from __future__ import annotations

import time

from app import supa
from app.engine.present import present, same_unit
from app.engine.scoring import offer_totals, score_lines

_norm_cache: tuple[float, dict] | None = None
_NORM_TTL = 60.0
_prefs_cache: tuple[float, dict] | None = None
_PREFS_TTL = 30.0

_DEFAULT_PREFS = {
    "index_factor": "1",
    "price_book": "NK 150 / 25.05.2021",
    "tender_period": "2026-Q2",
    "work_type": "construction",
    "under": -15,
    "over": 15,
    "severe": -30,
}


async def get_prefs() -> dict:
    global _prefs_cache
    now = time.time()
    if _prefs_cache and _prefs_cache[0] > now:
        return dict(_prefs_cache[1])
    rows = await supa.db_select("app_settings", {"key": "eq.pricing", "select": "value"})
    prefs = dict(_DEFAULT_PREFS)
    if rows and isinstance(rows[0].get("value"), dict):
        prefs.update(rows[0]["value"])
    _prefs_cache = (now + _PREFS_TTL, prefs)
    return dict(prefs)


def invalidate_prefs() -> None:
    global _prefs_cache
    _prefs_cache = None
    invalidate_portfolio()


async def get_norms() -> dict:
    global _norm_cache
    now = time.time()
    if _norm_cache and _norm_cache[0] > now:
        return _norm_cache[1]
    rows = await supa.db_select("reference_prices", {"select": "*", "order": "code"})
    index = {row["code"]: row for row in rows}
    _norm_cache = (now + _NORM_TTL, index)
    return index


def invalidate_norms() -> None:
    global _norm_cache
    _norm_cache = None
    invalidate_portfolio()


_bundle_cache: dict[str, tuple[float, dict]] = {}
_BUNDLE_TTL = 12.0


def invalidate_portfolio() -> None:
    _bundle_cache.clear()


async def get_portfolio(user) -> dict:
    """Estimates plus every line, scoped strictly per user+role and cached briefly."""
    uid = str(getattr(user, "id", "") or "")
    role = str(getattr(user, "role", "") or "")
    key = f"{uid}:{role}"
    now = time.time()
    hit = _bundle_cache.get(key)
    if hit and hit[0] > now:
        return hit[1]
    norms = await get_norms()
    prefs = await get_prefs()
    filters = {"select": "*", "order": "created_at.desc"}
    if role != "admin":
        filters["created_by"] = f"eq.{uid}"
    estimates = await supa.db_select("estimates", filters)
    lines_map = await fetch_lines_by_estimate([str(est["id"]) for est in estimates])
    data = {"norms": norms, "prefs": prefs, "estimates": estimates, "lines_map": lines_map}
    _bundle_cache[key] = (now + _BUNDLE_TTL, data)
    return data


_portfolio = get_portfolio


async def fetch_lines_by_estimate(estimate_ids: list[str]) -> dict[str, list[dict]]:
    """Fetch all estimate_lines for a set of estimates in a single database query."""
    if not estimate_ids:
        return {}
    params = {"select": "*", "order": "line_no"}
    if len(estimate_ids) == 1:
        params["estimate_id"] = f"eq.{estimate_ids[0]}"
    else:
        params["estimate_id"] = f"in.({','.join(estimate_ids)})"
    all_lines = await supa.db_select("estimate_lines", params)
    grouped: dict[str, list[dict]] = {eid: [] for eid in estimate_ids}
    for row in all_lines:
        eid = str(row.get("estimate_id") or "")
        if eid in grouped:
            grouped[eid].append(row)
    return grouped


def _present_lines_sync(lines, norms, prefs):
    return [present(row, norms.get(row.get("suggested_code") or ""), prefs) for row in lines]


async def _present_lines(lines, norms, prefs):
    return _present_lines_sync(lines, norms, prefs)


async def list_estimates(user, *, estimates_rows: list[dict] | None = None, lines_map: dict[str, list[dict]] | None = None) -> list[dict]:
    if estimates_rows is None or lines_map is None:
        bundle = await _portfolio(user)
        norms = bundle["norms"]
        prefs = bundle["prefs"]
        estimates = bundle["estimates"] if estimates_rows is None else estimates_rows
        if lines_map is None:
            lines_map = bundle["lines_map"]
    else:
        norms = await get_norms()
        prefs = await get_prefs()
        estimates = estimates_rows

    out = []
    for est in estimates:
        eid = str(est["id"])
        presented = _present_lines_sync(lines_map.get(eid, []), norms, prefs)
        scored = score_lines(presented, prefs)
        decision = est.get("decision") if isinstance(est.get("decision"), dict) else {}
        out.append({
            "id": eid,
            "title_en": est["title"],
            "title_az": est["title"],
            "source": est["source"],
            "kind": est["kind"],
            "status": est["status"],
            "lines": len(presented),
            "waiting": sum(1 for line in presented if line["match"] == "needs_review"),
            "issues": {
                "under": sum(1 for line in presented if line["included"] and line["flag"] == "under"),
                "over": sum(1 for line in presented if line["included"] and line["flag"] == "over"),
                "gap": sum(1 for line in presented if line["included"] and line["flag"] == "gap"),
                "arithmetic": sum(1 for line in presented if line["included"] and line["flag"] == "arithmetic"),
            },
            "light": scored["light"],
            "deviation_pct": scored["deviation_pct"],
            "contractor_total": scored["contractor_total"],
            "reference_total": scored["reference_total"],
            "sentence_en": scored["sentence_en"],
            "sentence_az": scored["sentence_az"],
            "decision": decision.get("choice", "") if decision else "",
            "decision_by": decision.get("by", "") if decision else "",
            "decision_note": decision.get("note", "") if decision else "",
            "has_file": bool(est.get("file_path")),
            "created_at": est["created_at"],
            "created_by": est.get("created_by"),
        })
    return out


async def desk_lines(user) -> list[dict]:
    """Every presented line for the desk charts, from the shared portfolio load."""
    bundle = await _portfolio(user)
    norms, prefs = bundle["norms"], bundle["prefs"]
    rows = []
    for est in bundle["estimates"]:
        eid = str(est["id"])
        for line in _present_lines_sync(bundle["lines_map"].get(eid, []), norms, prefs):
            rows.append({
                **line,
                "project_id": eid,
                "project_en": est["title"],
                "project_az": est["title"],
                "file_kind": est.get("kind") or "",
            })
    return rows


async def compare_board(user) -> dict:
    """Build the multi-bid comparison matrix from the shared portfolio load."""
    bundle = await _portfolio(user)
    norms, prefs = bundle["norms"], bundle["prefs"]
    estimates = bundle["estimates"]
    lines_map = bundle["lines_map"]

    files = []
    grouped: dict[str, dict] = {}
    for est in estimates:
        eid = str(est["id"])
        presented = _present_lines_sync(lines_map.get(eid, []), norms, prefs)
        scored = {**score_lines(presented, prefs), **offer_totals(presented)}
        files.append({
            "id": eid,
            "title_en": est["title"],
            "title_az": est["title"],
            "kind": est["kind"],
            "score": scored,
            "line_count": len(presented),
        })
        for line in presented:
            code = line["code"]
            if not code:
                continue
            if code not in grouped:
                grouped[code] = {
                    "code": code,
                    "name_en": line["name_en"],
                    "name_az": line["name_az"],
                    "unit": line["unit"],
                    "reference_rate": float(line["reference_rate"] or 0),
                    "offers": {},
                }
            rate = None if line["contractor_rate"] is None else float(line["contractor_rate"])
            grouped[code]["offers"][eid] = {
                "rate": rate,
                "deviation": line["deviation_pct"],
                "flag": line["flag"],
            }

    rows = []
    for row in grouped.values():
        rates = [o["rate"] for o in row["offers"].values() if o["rate"] is not None]
        lowest = min(rates) if rates else None
        ref = row["reference_rate"]
        spread = round(((max(rates) - min(rates)) / ref) * 100, 1) if len(rates) > 1 and ref else None
        rows.append({**row, "lowest": lowest, "spread": spread})
    rows.sort(key=lambda r: (r["spread"] if r["spread"] is not None else -1), reverse=True)
    return {"files": files, "rows": rows}


async def snapshot(estimate_id: str, user) -> dict | None:
    bundle = await _portfolio(user)
    norms, prefs = bundle["norms"], bundle["prefs"]
    all_estimates = bundle["estimates"]
    est = next((row for row in all_estimates if str(row["id"]) == str(estimate_id)), None)
    if not est:
        return None
    lines_map = bundle["lines_map"]
    lines = lines_map.get(str(estimate_id), [])
    presented = _present_lines_sync(lines, norms, prefs)
    line_map = (est.get("reading") or {}).get("line_map") if isinstance(est.get("reading"), dict) else None
    if isinstance(line_map, list):
        for idx, item in enumerate(presented):
            raw_no = lines[idx].get("line_no") if idx < len(lines) else None
            map_idx = (int(raw_no) - 1) if raw_no else idx
            if 0 <= map_idx < len(line_map) and isinstance(line_map[map_idx], dict):
                item["source_loc"] = line_map[map_idx]
    scored = score_lines(presented, prefs)
    projects = await list_estimates(user, estimates_rows=all_estimates, lines_map=lines_map)
    return {
        "id": str(est["id"]),
        "title_en": est["title"],
        "title_az": est["title"],
        "source": est["source"],
        "kind": est["kind"],
        "status": est["status"],
        "price_book": prefs.get("price_book"),
        "tender_period": prefs.get("tender_period"),
        "index_factor": str(prefs.get("index_factor")),
        "notice_en": "Sample catalog. Official FHN prices are not loaded. The index is a sample.",
        "notice_az": "N\u00fcmun\u0259 kataloqu. R\u0259smi FHN qiym\u0259ti y\u00fckl\u0259nm\u0259yib. \u0130ndeks n\u00fcmun\u0259dir.",
        "lines": presented,
        "score": scored,
        "decision": est.get("decision"),
        "reading": est.get("reading"),
        "projects": projects,
        "scope": [],
        "has_file": bool(est.get("file_path")),
        "can_remap": bool(est.get("file_path")),
        "norm_choices": [
            {"code": n["code"], "name_az": n["name_az"], "name_en": n["name_en"], "unit": n["unit"]}
            for n in norms.values()
        ],
    }


async def recompute_estimate(estimate_id: str) -> None:
    """Store the headline risk/deviation/totals on the estimate row."""
    norms = await get_norms()
    prefs = await get_prefs()
    lines = await supa.db_select("estimate_lines", {"estimate_id": f"eq.{estimate_id}", "select": "*"})
    presented = [present(row, norms.get(row.get("suggested_code") or ""), prefs) for row in lines]
    scored = score_lines(presented, prefs)
    waiting = sum(1 for line in presented if line["match"] == "needs_review")
    await supa.db_update(
        "estimates",
        {"id": f"eq.{estimate_id}"},
        {
            "risk_light": scored["light"],
            "deviation_pct": scored["deviation_pct"],
            "contractor_total": scored["contractor_total"],
            "reference_total": scored["reference_total"],
            "status": "review" if waiting == 0 else "matching",
            "updated_at": "now()",
        },
        returning=False,
    )
    invalidate_portfolio()


async def build_lines(rows, norms) -> list[dict]:
    """Shape parsed file rows into estimate_line records with an initial match."""
    from app.engine.matching import suggest

    built = []
    for index, item in enumerate(rows, start=1):
        code = str(item.get("code") or "").strip()
        exact = norms.get(code)
        rate = item.get("rate")
        amount = item.get("amount")
        base = {
            "line_no": index,
            "source_name": item.get("name") or "",
            "unit": item.get("unit") or "",
            "qty": str(item.get("qty") or 1),
            "contractor_rate": None if rate is None else str(rate),
            "contractor_amount": None if amount is None else str(amount),
            "part": item.get("part") or "",
            "gap": rate is None and amount is None,
            "code": code,
        }
        if exact:
            clash = bool(item.get("unit")) and not same_unit(item.get("unit"), exact["unit"])
            base.update({
                "suggested_code": exact["code"],
                "match_status": "needs_review" if clash else "confirmed",
                "confidence": 0.4 if clash else 1,
                "included": rate is not None and not clash,
            })
        else:
            guess, score = suggest(item.get("name") or "", list(norms.values()))
            base.update({
                "suggested_code": guess,
                "match_status": "needs_review",
                "confidence": score,
                "included": rate is None,
            })
        built.append(base)
    return built
