"""Present estimate lines and build the frontend-compatible snapshot."""

from __future__ import annotations

from typing import Any

from app.db import get_supabase
from app.matching import list_norms, norm_by_code
from app.pricing import D, money, percent, rate_parts
from app.scoring import score_lines


def same_unit(a: str, b: str) -> bool:
    left = (a or "").lower().replace(" ", "")
    right = (b or "").lower().replace(" ", "")
    aliases = {
        "m3": {"m3", "m³", "куб.м", "kub.m"},
        "m2": {"m2", "m²", "кв.м", "kv.m"},
        "m": {"m", "м", "lm", "п.м"},
        "t": {"t", "ton", "т"},
        "pcs": {"əd", "ed", "pcs", "шт", "each"},
    }
    if left == right:
        return True
    for group in aliases.values():
        if left in group and right in group:
            return True
    return False


def present_line(row: dict[str, Any], prefs: dict[str, Any] | None = None) -> dict[str, Any]:
    prefs = prefs or {"under": -15, "over": 15, "index": 1, "workType": "construction"}
    code = row.get("suggested_code") or row.get("code") or row.get("ai_code") or ""
    norm = norm_by_code(code) or {}
    index = prefs.get("index", 1)
    work_type = prefs.get("workType", "construction")
    full = rate_parts(
        norm.get("labor", 0),
        norm.get("machinist", 0),
        norm.get("machine", 0),
        norm.get("material", 0),
        work_type=work_type,
        index_factor=index,
    )
    manual = row.get("manual_rate")
    if manual is not None and manual != "":
        rate = money(manual)
        parts = {"wage": 0, "machine": 0, "material": 0, "overhead": 0, "profit": 0, "other": float(rate), "total": rate}
    else:
        rate = full["total"]
        parts = full

    qty = D(row.get("qty") or 1)
    reference_amount = money(rate * qty)
    contractor_rate = row.get("contractor_rate")
    computed_amount = None if contractor_rate is None or contractor_rate == "" else money(D(contractor_rate) * qty)
    contractor_amount = row.get("contractor_amount")
    if contractor_amount in (None, ""):
        contractor_amount = computed_amount

    flag = "close"
    deviation = None
    if row.get("gap") or contractor_rate is None or contractor_rate == "":
        flag = "gap"
    elif reference_amount == 0:
        flag = "close"
    else:
        deviation = percent(((D(computed_amount or 0) - reference_amount) / reference_amount) * 100)
        if contractor_amount is not None and computed_amount is not None:
            stated = D(contractor_amount)
            tolerance = max(D("0.05"), abs(computed_amount) * D("0.0005"))
            if abs(stated - computed_amount) > tolerance:
                flag = "arithmetic"
        if flag != "arithmetic":
            if deviation <= D(prefs.get("under", -15)):
                flag = "under"
            elif deviation >= D(prefs.get("over", 15)):
                flag = "over"
            else:
                flag = "close"

    unit = row.get("unit") or norm.get("unit") or ""
    unit_clash = bool(unit and norm.get("unit") and not same_unit(unit, norm.get("unit", "")) and manual in (None, ""))
    if unit_clash and row.get("match_status") != "confirmed":
        flag = "unit"
        deviation = None

    match = row.get("match_status") or "needs_review"
    included = bool(row.get("included") and match == "confirmed")

    return {
        "id": row.get("id"),
        "code": code,
        "name_az": row.get("source_name") or norm.get("name_az") or "",
        "name_en": row.get("source_name") or norm.get("name_en") or "",
        "section_az": norm.get("section_az") or "",
        "section_en": norm.get("section_en") or "",
        "unit": unit,
        "qty": str(float(qty)),
        "contractor_rate": None if contractor_rate in (None, "") else f"{money(contractor_rate):.2f}",
        "contractor_amount": None if contractor_amount in (None, "") else f"{money(contractor_amount):.2f}",
        "computed_amount": None if computed_amount is None else f"{computed_amount:.2f}",
        "reference_rate": f"{money(rate):.2f}",
        "reference_amount": f"{reference_amount:.2f}",
        "parts": {
            "wage": f"{money(parts.get('wage', 0)):.2f}",
            "machine": f"{money(parts.get('machine', 0)):.2f}",
            "material": f"{money(parts.get('material', 0)):.2f}",
            "overhead": f"{money(parts.get('overhead', 0)):.2f}",
            "profit": f"{money(parts.get('profit', 0)):.2f}",
            "other": f"{money(parts.get('other', 0)):.2f}",
        },
        "deviation_pct": None if deviation is None else str(deviation),
        "flag": flag,
        "match": match,
        "confidence": str(row.get("confidence") or row.get("ai_confidence") or 0),
        "ai_code": row.get("ai_code") or "",
        "ai_confidence": row.get("ai_confidence"),
        "ai_rationale": row.get("ai_rationale") or "",
        "ref_unit": norm.get("unit") or "",
        "unit_clash": unit_clash,
        "part": row.get("part") or "",
        "unit_note": row.get("unit_note") or "",
        "manual_rate": None if manual in (None, "") else float(manual),
        "manual_reason": row.get("manual_reason") or "",
        "confirmed_by": row.get("confirmed_by") or "",
        "confirmed_at": row.get("confirmed_at"),
        "included": included,
        "gap": bool(row.get("gap")),
        "coded": bool(row.get("code")),
    }


def load_prefs() -> dict[str, Any]:
    result = get_supabase().table("app_settings").select("key,value").execute()
    prefs = {"under": -15, "over": 15, "severe": -30, "index": 1, "workType": "construction", "scopeOn": True}
    for row in result.data or []:
        if row["key"] == "prefs" and isinstance(row.get("value"), dict):
            prefs.update(row["value"])
    return prefs


def snapshot(estimate_id: str) -> dict[str, Any] | None:
    sb = get_supabase()
    est = sb.table("estimates").select("*").eq("id", estimate_id).limit(1).execute().data
    if not est:
        return None
    estimate = est[0]
    lines_raw = sb.table("estimate_lines").select("*").eq("estimate_id", estimate_id).order("line_no").execute().data or []
    prefs = load_prefs()
    presented = [present_line(row, prefs) for row in lines_raw]
    scored = score_lines(presented, prefs)
    projects = list_projects()
    return {
        "id": estimate["id"],
        "title_az": estimate.get("title") or "",
        "title_en": estimate.get("title") or "",
        "catalog": "sample",
        "source": estimate.get("source") or "upload",
        "kind": estimate.get("kind") or "file",
        "projects": projects,
        "price_book": "NK 150 / 25.05.2021",
        "tender_period": "2026-Q2",
        "index_factor": str(prefs.get("index", 1)),
        "notice_az": "Üstəlik xərc və smeta gəliri 25 may 2021-ci il tarixli 150 nömrəli Qərarın 1 və 2 nömrəli əlavələrindəndir.",
        "notice_en": "Overhead and profit are from Annexes 1 and 2 of Decision No. 150 of 25 May 2021.",
        "lines": presented,
        "score": scored,
        "decision": estimate.get("decision"),
        "scope": [],
        "reading": estimate.get("reading"),
        "can_remap": bool(estimate.get("file_path")),
        "norm_choices": [
            {"code": n["code"], "name_az": n.get("name_az"), "name_en": n.get("name_en")}
            for n in list_norms()
        ],
    }


def list_projects() -> list[dict[str, Any]]:
    sb = get_supabase()
    estimates = sb.table("estimates").select("*").order("created_at", desc=True).execute().data or []
    prefs = load_prefs()
    out = []
    for estimate in estimates:
        lines_raw = sb.table("estimate_lines").select("*").eq("estimate_id", estimate["id"]).execute().data or []
        presented = [present_line(row, prefs) for row in lines_raw]
        scored = score_lines(presented, prefs)
        out.append({
            "id": estimate["id"],
            "title_en": estimate.get("title") or "",
            "title_az": estimate.get("title") or "",
            "source": estimate.get("source") or "upload",
            "kind": estimate.get("kind") or "file",
            "lines": len(presented),
            "waiting": sum(1 for line in presented if line.get("match") == "needs_review"),
            "issues": {
                "under": sum(1 for line in presented if line.get("included") and line.get("flag") == "under"),
                "over": sum(1 for line in presented if line.get("included") and line.get("flag") == "over"),
                "gap": sum(1 for line in presented if line.get("included") and line.get("flag") == "gap"),
                "arithmetic": sum(1 for line in presented if line.get("included") and line.get("flag") == "arithmetic"),
            },
            "light": scored["light"],
            "deviation_pct": scored["deviation_pct"],
            "decision": (estimate.get("decision") or {}).get("choice") if isinstance(estimate.get("decision"), dict) else "",
            "active": False,
            "createdAt": estimate.get("created_at") or 0,
        })
    return out


def refresh_estimate_score(estimate_id: str) -> dict[str, Any]:
    snap = snapshot(estimate_id)
    if not snap:
        return {}
    score = snap["score"]
    get_supabase().table("estimates").update({
        "risk_light": score["light"],
        "deviation_pct": score["deviation_pct"],
        "contractor_total": score["contractor_total"],
        "reference_total": score["reference_total"],
        "status": "decided" if snap.get("decision") else "review",
    }).eq("id", estimate_id).execute()
    return snap
