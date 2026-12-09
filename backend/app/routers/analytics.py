"""Dashboard aggregates and the admin audit trail."""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends

from app import service, supa
from app.engine.present import present
from app.engine.scoring import score_lines
from app.security import CurrentUser, current_user, require_admin

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/analytics/overview")
async def overview(user: CurrentUser = Depends(current_user)):
    norms = await service.get_norms()
    prefs = await service.get_prefs()
    filters = {"select": "*", "order": "created_at.desc"}
    if user.role != "admin":
        filters["created_by"] = f"eq.{user.id}"
    estimates = await supa.db_select("estimates", filters)

    risk = Counter()
    status_mix = Counter()
    files = []
    money = []
    sections: dict[str, dict] = {}
    waiting_total = 0
    decided = 0

    for est in estimates:
        lines = await supa.db_select("estimate_lines", {"estimate_id": f"eq.{est['id']}", "select": "*", "order": "line_no"})
        presented = [present(row, norms.get(row.get("suggested_code") or ""), prefs) for row in lines]
        scored = score_lines(presented, prefs)
        risk[scored["light"]] += 1
        waiting_total += sum(1 for line in presented if line["match"] == "needs_review")
        if est.get("decision"):
            decided += 1
        for line in presented:
            if line["included"] and line["flag"] in ("under", "over", "gap", "arithmetic"):
                status_mix[line["flag"]] += 1
            if line["included"]:
                key = line["section_en"] or "Other"
                bucket = sections.setdefault(key, {"name_en": key, "name_az": line["section_az"] or key, "contractor": 0.0, "reference": 0.0})
                bucket["contractor"] += float(line["contractor_amount"] or 0)
                bucket["reference"] += float(line["reference_amount"] or 0)
        files.append({
            "id": est["id"], "title_en": est["title"], "light": scored["light"],
            "deviation_pct": scored["deviation_pct"],
        })
        money.append({
            "id": est["id"], "title_en": est["title"], "light": scored["light"],
            "contractor": float(scored["contractor_total"]), "reference": float(scored["reference_total"]),
            "deviation_pct": scored["deviation_pct"],
        })

    section_rows = []
    for bucket in sections.values():
        ref = bucket["reference"]
        dev = ((bucket["contractor"] - ref) / ref * 100) if ref else 0.0
        section_rows.append({"name_en": bucket["name_en"], "name_az": bucket["name_az"], "deviation": round(dev, 1)})
    section_rows.sort(key=lambda s: s["deviation"])

    return {
        "total": len(estimates),
        "risk": {"red": risk.get("red", 0), "amber": risk.get("amber", 0), "green": risk.get("green", 0)},
        "status_mix": dict(status_mix),
        "files": files,
        "money": money,
        "sections": section_rows,
        "waiting": waiting_total,
        "decided": decided,
    }


@router.get("/audit-logs")
async def audit_logs(limit: int = 100, _: CurrentUser = Depends(require_admin)):
    limit = max(1, min(limit, 500))
    rows = await supa.db_select("audit_logs", {"select": "*", "order": "at.desc", "limit": str(limit)})
    return {"logs": rows}
