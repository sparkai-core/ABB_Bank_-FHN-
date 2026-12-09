from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from app.auth import User, get_current_user, require_writer
from app.config import get_settings
from app.db import audit, get_supabase
from app.matching import match_lines_ai, norm_by_code
from app.models import ColumnMapBody, ConfirmLineBody, DecisionBody, EditLineBody, GapBody, ManualRateBody
from app.parsing import inspect_file, read_file
from app.present import list_projects, refresh_estimate_score, snapshot

router = APIRouter(tags=["estimates"])


def _store_file(estimate_id: str, filename: str, data: bytes, content_type: str, user: User) -> str:
    settings = get_settings()
    path = f"{user.id}/{estimate_id}/{filename}"
    sb = get_supabase()
    sb.storage.from_(settings.storage_bucket).upload(
        path,
        data,
        file_options={"content-type": content_type or "application/octet-stream", "upsert": "true"},
    )
    sb.table("files").insert({
        "estimate_id": estimate_id,
        "filename": filename,
        "content_type": content_type or "application/octet-stream",
        "size_bytes": len(data),
        "storage_path": path,
        "uploaded_by": user.id,
    }).execute()
    return path


def _insert_lines(estimate_id: str, matched: list[dict[str, Any]]):
    rows = []
    for index, item in enumerate(matched):
        rows.append({
            "estimate_id": estimate_id,
            "line_no": index + 1,
            "source_name": item.get("name") or item.get("source_name") or "",
            "code": item.get("code") or "",
            "suggested_code": item.get("suggested_code") or "",
            "unit": item.get("unit") or "",
            "qty": item.get("qty") if item.get("qty") is not None else 1,
            "contractor_rate": item.get("rate"),
            "contractor_amount": item.get("amount"),
            "part": item.get("part") or "",
            "ai_code": item.get("ai_code"),
            "ai_confidence": item.get("ai_confidence"),
            "ai_rationale": item.get("ai_rationale"),
            "match_status": item.get("match_status") or "needs_review",
            "confidence": item.get("confidence") or 0,
            "included": bool(item.get("included")),
            "gap": item.get("rate") is None,
        })
    if rows:
        get_supabase().table("estimate_lines").insert(rows).execute()


@router.get("/api/projects")
def projects(_: Annotated[User, Depends(get_current_user)]):
    return {"projects": list_projects()}


@router.get("/api/estimates/{estimate_id}")
def get_estimate(estimate_id: str, _: Annotated[User, Depends(get_current_user)]):
    snap = snapshot(estimate_id)
    if not snap:
        raise HTTPException(404, "Estimate not found")
    return snap


@router.post("/api/upload")
async def upload_estimate(
    user: Annotated[User, Depends(require_writer)],
    file: UploadFile = File(...),
    remap_json: str | None = Form(None),
):
    data = await file.read()
    filename = file.filename or "estimate"
    override = None
    if remap_json:
        import json
        override = json.loads(remap_json)
    try:
        rows, kind, report = read_file(filename, data, override)
    except ValueError as err:
        detail = {"detail": str(err)}
        if getattr(err, "code", None) == "NO_LINES":
            detail["code"] = "NO_LINES"
            detail["report"] = getattr(err, "report", None)
        raise HTTPException(400, detail) from err

    matched = match_lines_ai(rows)
    estimate_id = str(uuid.uuid4())
    path = _store_file(estimate_id, filename, data, file.content_type or "application/octet-stream", user)
    sb = get_supabase()
    sb.table("estimates").insert({
        "id": estimate_id,
        "title": filename,
        "source": "upload",
        "kind": kind or "file",
        "status": "matching",
        "reading": report,
        "file_path": path,
        "created_by": user.id,
    }).execute()
    _insert_lines(estimate_id, matched)
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "estimate.upload", "estimate", estimate_id, {"filename": filename, "lines": len(matched)})
    return snap


@router.post("/api/estimates/{estimate_id}/inspect")
async def inspect_estimate(estimate_id: str, user: Annotated[User, Depends(get_current_user)]):
    sb = get_supabase()
    est = sb.table("estimates").select("*").eq("id", estimate_id).limit(1).execute().data
    if not est or not est[0].get("file_path"):
        raise HTTPException(404, "Stored file not found")
    settings = get_settings()
    raw = sb.storage.from_(settings.storage_bucket).download(est[0]["file_path"])
    return inspect_file(est[0]["title"], raw)


@router.post("/api/estimates/inspect-bytes")
async def inspect_bytes(user: Annotated[User, Depends(require_writer)], file: UploadFile = File(...)):
    data = await file.read()
    return inspect_file(file.filename or "estimate", data)


@router.post("/api/estimates/{estimate_id}/remap")
def remap_estimate(estimate_id: str, body: ColumnMapBody, user: Annotated[User, Depends(require_writer)]):
    sb = get_supabase()
    est = sb.table("estimates").select("*").eq("id", estimate_id).limit(1).execute().data
    if not est or not est[0].get("file_path"):
        raise HTTPException(404, "Stored file not found")
    settings = get_settings()
    raw = sb.storage.from_(settings.storage_bucket).download(est[0]["file_path"])
    override = {"header_at": body.header_at, "header_map": body.header_map, "sheet": body.sheet}
    try:
        rows, kind, report = read_file(est[0]["title"], raw, override)
    except ValueError as err:
        raise HTTPException(400, str(err)) from err
    matched = match_lines_ai(rows)
    sb.table("estimate_lines").delete().eq("estimate_id", estimate_id).execute()
    _insert_lines(estimate_id, matched)
    sb.table("estimates").update({"reading": report, "kind": kind, "status": "matching"}).eq("id", estimate_id).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "estimate.remap", "estimate", estimate_id)
    return snap


@router.post("/api/estimates/{estimate_id}/match")
def rematch(estimate_id: str, user: Annotated[User, Depends(require_writer)]):
    sb = get_supabase()
    lines = sb.table("estimate_lines").select("*").eq("estimate_id", estimate_id).order("line_no").execute().data or []
    payload = [{
        "name": line.get("source_name"),
        "unit": line.get("unit"),
        "code": line.get("code"),
        "qty": line.get("qty"),
        "rate": line.get("contractor_rate"),
        "amount": line.get("contractor_amount"),
    } for line in lines]
    matched = match_lines_ai(payload)
    for line, item in zip(lines, matched):
        sb.table("estimate_lines").update({
            "suggested_code": item.get("suggested_code") or "",
            "ai_code": item.get("ai_code"),
            "ai_confidence": item.get("ai_confidence"),
            "ai_rationale": item.get("ai_rationale"),
            "confidence": item.get("confidence") or 0,
            "match_status": "needs_review" if line.get("match_status") != "confirmed" else "confirmed",
        }).eq("id", line["id"]).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "estimate.match", "estimate", estimate_id)
    return snap


@router.post("/api/estimates/{estimate_id}/lines/{line_id}/confirm")
def confirm_line(estimate_id: str, line_id: str, body: ConfirmLineBody, user: Annotated[User, Depends(require_writer)]):
    if not norm_by_code(body.code):
        raise HTTPException(404, "Norm not found")
    get_supabase().table("estimate_lines").update({
        "suggested_code": body.code,
        "match_status": "confirmed",
        "included": True,
        "confidence": 1,
        "confirmed_by": user.id,
        "confirmed_at": "now()",
    }).eq("id", line_id).eq("estimate_id", estimate_id).execute()
    # supabase-py may not accept 'now()' string for timestamptz via update; use ISO
    from datetime import datetime, timezone
    get_supabase().table("estimate_lines").update({
        "confirmed_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", line_id).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "line.confirm", "estimate_line", line_id, {"code": body.code})
    return snap


@router.post("/api/estimates/{estimate_id}/confirm-all")
def confirm_all(estimate_id: str, user: Annotated[User, Depends(require_writer)], min_confidence: float = 0.0):
    from datetime import datetime, timezone
    sb = get_supabase()
    lines = sb.table("estimate_lines").select("*").eq("estimate_id", estimate_id).execute().data or []
    count = 0
    now = datetime.now(timezone.utc).isoformat()
    for line in lines:
        if line.get("match_status") != "needs_review":
            continue
        if float(line.get("confidence") or 0) < min_confidence:
            continue
        if not norm_by_code(line.get("suggested_code") or ""):
            continue
        sb.table("estimate_lines").update({
            "match_status": "confirmed",
            "included": True,
            "confirmed_by": user.id,
            "confirmed_at": now,
        }).eq("id", line["id"]).execute()
        count += 1
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "line.confirm_all", "estimate", estimate_id, {"count": count})
    return {"snapshot": snap, "count": count}


@router.post("/api/estimates/{estimate_id}/lines/{line_id}/manual")
def manual_rate(estimate_id: str, line_id: str, body: ManualRateBody, user: Annotated[User, Depends(require_writer)]):
    from datetime import datetime, timezone
    get_supabase().table("estimate_lines").update({
        "manual_rate": body.rate,
        "manual_reason": body.reason,
        "match_status": "confirmed",
        "included": True,
        "confirmed_by": user.id,
        "confirmed_at": datetime.now(timezone.utc).isoformat(),
    }).eq("id", line_id).eq("estimate_id", estimate_id).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "line.manual", "estimate_line", line_id)
    return snap


@router.post("/api/estimates/{estimate_id}/lines/{line_id}/edit")
def edit_line(estimate_id: str, line_id: str, body: EditLineBody, user: Annotated[User, Depends(require_writer)]):
    patch: dict[str, Any] = {}
    if body.qty is not None:
        patch["qty"] = body.qty
    if body.unit is not None:
        patch["unit"] = body.unit
    if body.contractor_rate is not None:
        patch["contractor_rate"] = body.contractor_rate
        patch["gap"] = False
        patch["contractor_amount"] = None
    if not patch:
        raise HTTPException(400, "Nothing to update")
    get_supabase().table("estimate_lines").update(patch).eq("id", line_id).eq("estimate_id", estimate_id).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "line.edit", "estimate_line", line_id, patch)
    return snap


@router.post("/api/estimates/{estimate_id}/lines/{line_id}/gap")
def set_gap(estimate_id: str, line_id: str, body: GapBody, user: Annotated[User, Depends(require_writer)]):
    get_supabase().table("estimate_lines").update({"included": body.required}).eq("id", line_id).eq("estimate_id", estimate_id).execute()
    return refresh_estimate_score(estimate_id)


@router.post("/api/estimates/{estimate_id}/decision")
def decide(estimate_id: str, body: DecisionBody, user: Annotated[User, Depends(require_writer)]):
    from datetime import datetime, timezone
    decision = {"choice": body.choice, "note": body.note or "", "by": user.email, "at": datetime.now(timezone.utc).isoformat()}
    get_supabase().table("estimates").update({"decision": decision, "status": "decided"}).eq("id", estimate_id).execute()
    snap = refresh_estimate_score(estimate_id)
    audit(user.id, user.email, "estimate.decide", "estimate", estimate_id, decision)
    return snap


@router.delete("/api/estimates/{estimate_id}")
def delete_estimate(estimate_id: str, user: Annotated[User, Depends(require_writer)]):
    sb = get_supabase()
    est = sb.table("estimates").select("*").eq("id", estimate_id).limit(1).execute().data
    if not est:
        raise HTTPException(404, "Estimate not found")
    if not user.is_admin and est[0].get("created_by") != user.id:
        raise HTTPException(403, "Only the owner or an admin can delete this estimate")
    settings = get_settings()
    if est[0].get("file_path"):
        try:
            sb.storage.from_(settings.storage_bucket).remove([est[0]["file_path"]])
        except Exception:
            pass
    sb.table("estimate_lines").delete().eq("estimate_id", estimate_id).execute()
    sb.table("files").delete().eq("estimate_id", estimate_id).execute()
    sb.table("estimates").delete().eq("id", estimate_id).execute()
    audit(user.id, user.email, "estimate.delete", "estimate", estimate_id)
    return {"ok": True, "projects": list_projects()}
