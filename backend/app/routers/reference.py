"""FHN reference price book: browse and (editor) adjust unit rate components."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app import service, supa
from app.engine.pricing import unit_rate
from app.security import CurrentUser, current_user, require_editor

router = APIRouter(prefix="/api/reference-prices", tags=["reference"])


@router.get("")
async def list_prices(user: CurrentUser = Depends(current_user)):
    prefs = await service.get_prefs()
    norms = await service.get_norms()
    work_type = prefs.get("work_type", "construction")
    index = prefs.get("index_factor", "1")
    rows = []
    for norm in norms.values():
        rows.append({
            **norm,
            "reference_rate": str(unit_rate(norm["labor"], norm["machinist"], norm["machine"], norm["material"], work_type, index)),
        })
    rows.sort(key=lambda r: r["code"])
    return {"prices": rows, "price_book": prefs.get("price_book"), "index_factor": str(index)}


class PricePatch(BaseModel):
    labor: float | None = Field(default=None, ge=0)
    machinist: float | None = Field(default=None, ge=0)
    machine: float | None = Field(default=None, ge=0)
    material: float | None = Field(default=None, ge=0)


@router.patch("/{code}")
async def update_price(code: str, patch: PricePatch, user: CurrentUser = Depends(require_editor)):
    changes = {k: v for k, v in patch.model_dump().items() if v is not None}
    if not changes:
        raise HTTPException(400, "Nothing to update")
    rows = await supa.db_select("reference_prices", {"code": f"eq.{code}", "select": "code"})
    if not rows:
        raise HTTPException(404, "Norm not found")
    changes["updated_by"] = user.id
    changes["updated_at"] = "now()"
    changes["is_sample"] = False
    await supa.db_update("reference_prices", {"code": f"eq.{code}"}, changes, returning=False)
    service.invalidate_norms()
    await supa.audit(user.id, user.email, "reference.update", "reference_price", code, changes)
    return {"ok": True}
