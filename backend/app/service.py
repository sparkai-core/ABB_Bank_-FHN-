"""Estimate business logic: load norms and prefs, build snapshots, persist changes."""

from __future__ import annotations

import time

from app import supa
from app.engine.present import present, same_unit
from app.engine.scoring import score_lines

_norm_cache: tuple[float, dict] | None = None
_NORM_TTL = 30.0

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
    rows = await supa.db_select("app_settings", {"key": "eq.pricing", "select": "value"})
    prefs = dict(_DEFAULT_PREFS)
    if rows and isinstance(rows[0].get("value"), dict):
        prefs.update(rows[0]["value"])
    return prefs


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


async def _present_lines(lines, norms, prefs):
    return [present(row, norms.get(row.get("suggested_code") or ""), prefs) for row in lines]


async def list_estimates(user) -> list[dict]:
    norms = await get_norms()
    prefs = await get_prefs()
    filters = {"select": "*", "order": "created_at.desc"}
    if user.role != "admin":
        filters["created_by"] = f"eq.{user.id}"
    estimates = await supa.db_select("estimates", filters)
    out = []
    for est in estimates:
        lines = await supa.db_select("estimate_lines", {"estimate_id": f"eq.{est['id']}", "select": "*", "order": "line_no"})
        presented = await _present_lines(lines, norms, prefs)
        scored = score_lines(presented, prefs)
        out.append({
            "id": est["id"],
            "title_en": est["title"],
            "title_az": est["title"],
            "source": est["source"],
            "kind": est["kind"],
            "status": est["status"],
            "lines": len(presented),
            "waiting": sum(1 for line in presented if line["match"] == "needs_review"),
            "light": scored["light"],
            "deviation_pct": scored["deviation_pct"],
            "decision": (est.get("decision") or {}).get("choice", "") if est.get("decision") else "",
            "created_at": est["created_at"],
            "created_by": est.get("created_by"),
        })
    return out


async def snapshot(estimate_id: str, user) -> dict | None:
    rows = await supa.db_select("estimates", {"id": f"eq.{estimate_id}", "select": "*"})
    if not rows:
        return None
    est = rows[0]
    if user.role != "admin" and est.get("created_by") != user.id:
        return None
    norms = await get_norms()
    prefs = await get_prefs()
    lines = await supa.db_select("estimate_lines", {"estimate_id": f"eq.{estimate_id}", "select": "*", "order": "line_no"})
    presented = await _present_lines(lines, norms, prefs)
    line_map = (est.get("reading") or {}).get("line_map") if isinstance(est.get("reading"), dict) else None
    if isinstance(line_map, list):
        for idx, item in enumerate(presented):
            raw_no = lines[idx].get("line_no") if idx < len(lines) else None
            map_idx = (int(raw_no) - 1) if raw_no else idx
            if 0 <= map_idx < len(line_map) and isinstance(line_map[map_idx], dict):
                item["source_loc"] = line_map[map_idx]
    scored = score_lines(presented, prefs)
    return {
        "id": est["id"],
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
        "projects": await list_estimates(user),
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
            "gap": rate is None,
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
