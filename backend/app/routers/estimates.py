"""Estimate lifecycle: upload, read, match, review, decide."""

from __future__ import annotations

import json
import mimetypes
import re
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app import service, supa
from app.config import get_settings
from app.engine import matching, parsing
from app.security import CurrentUser, current_user, require_editor

router = APIRouter(prefix="/api/estimates", tags=["estimates"])

_ALLOWED_EXT = {"csv", "txt", "xlsx", "xlsm", "xls", "pdf", "docx"}


def _ext(name: str) -> str:
    return name.lower().rsplit(".", 1)[-1] if "." in name else ""


async def _owned(estimate_id: str, user: CurrentUser) -> dict:
    rows = await supa.db_select("estimates", {"id": f"eq.{estimate_id}", "select": "id,created_by"})
    if not rows:
        raise HTTPException(404, "Estimate not found")
    if user.role != "admin" and rows[0].get("created_by") != user.id:
        raise HTTPException(403, "You cannot access this estimate")
    return rows[0]


@router.get("")
async def list_all(user: CurrentUser = Depends(current_user)):
    return {"estimates": await service.list_estimates(user)}


@router.get("/compare")
async def compare_all(user: CurrentUser = Depends(current_user)):
    return await service.compare_board(user)


@router.get("/lines")
async def all_lines(user: CurrentUser = Depends(current_user)):
    return {"lines": await service.desk_lines(user)}


@router.get("/{estimate_id}")
async def get_one(estimate_id: str, user: CurrentUser = Depends(current_user)):
    snap = await service.snapshot(estimate_id, user)
    if snap is None:
        raise HTTPException(404, "Estimate not found")
    return snap


@router.post("/inspect")
async def inspect(file: UploadFile = File(...), user: CurrentUser = Depends(require_editor)):
    data = await file.read()
    try:
        return parsing.inspect_file(file.filename or "file", data)
    except parsing.ReadError as err:
        raise HTTPException(400, str(err))


@router.post("")
async def upload(
    file: UploadFile = File(...),
    override: str | None = Form(default=None),
    user: CurrentUser = Depends(require_editor),
):
    settings = get_settings()
    ext = _ext(file.filename or "")
    if ext and ext not in _ALLOWED_EXT:
        raise HTTPException(400, "Use a CSV, Excel, PDF, Word or text file.")
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {settings.max_upload_mb} MB.")

    override_obj = None
    if override:
        try:
            override_obj = json.loads(override)
        except json.JSONDecodeError:
            raise HTTPException(400, "Invalid column mapping.")

    try:
        rows, kind, report = parsing.read_file(file.filename or "file", data, override_obj)
    except parsing.NoLinesError as err:
        raise HTTPException(422, detail={"code": "NO_LINES", "message": str(err)})
    except parsing.ReadError as err:
        raise HTTPException(400, str(err))

    norms = await service.get_norms()
    built = await service.build_lines(rows, norms)

    created = await supa.db_insert("estimates", {
        "title": file.filename or "estimate",
        "source": "upload",
        "kind": kind,
        "status": "matching",
        "reading": report,
        "created_by": user.id,
    })
    estimate = created[0]
    estimate_id = estimate["id"]

    try:
        storage_name = _storage_filename(file.filename or "estimate")
        path = f"{estimate_id}/{storage_name}"
        await supa.storage_upload(path, data, file.content_type or "application/octet-stream")
        await supa.db_update("estimates", {"id": f"eq.{estimate_id}"}, {"file_path": path}, returning=False)
    except Exception as err:
        await supa.db_delete("estimates", {"id": f"eq.{estimate_id}"})
        raise HTTPException(502, "The file was read, but the original could not be stored. Upload it again.") from err

    for line in built:
        line["estimate_id"] = estimate_id
    try:
        await supa.db_insert("estimate_lines", built, returning=False)
    except Exception as err:
        await supa.db_delete("estimate_lines", {"estimate_id": f"eq.{estimate_id}"})
        await supa.db_delete("estimates", {"id": f"eq.{estimate_id}"})
        raise HTTPException(500, "The lines were read, but they could not be saved. Upload the file again.") from err
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "estimate.upload", "estimate", estimate_id,
                     {"filename": file.filename, "lines": len(built)})
    return await service.snapshot(estimate_id, user)


@router.post("/{estimate_id}/match")
async def match(estimate_id: str, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    settings = get_settings()
    norms = await service.get_norms()
    lines = await supa.db_select("estimate_lines", {
        "estimate_id": f"eq.{estimate_id}", "match_status": "eq.needs_review", "select": "id,source_name,unit",
    })
    if not lines:
        return await service.snapshot(estimate_id, user)
    payload = [{"id": line["id"], "name": line["source_name"], "unit": line.get("unit", "")} for line in lines]
    results = await matching.ai_match(
        payload, list(norms.values()), api_key=settings.openai_api_key, model=settings.openai_model,
    )
    for line_id, result in results.items():
        await supa.db_update("estimate_lines", {"id": f"eq.{line_id}"}, {
            "suggested_code": result["code"],
            "ai_code": result["code"],
            "ai_confidence": result["confidence"],
            "ai_rationale": result["rationale"],
            "confidence": result["confidence"],
        }, returning=False)
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "estimate.match", "estimate", estimate_id,
                     {"lines": len(results), "ai": bool(settings.openai_api_key)})
    return await service.snapshot(estimate_id, user)


class ConfirmBody(BaseModel):
    code: str = Field(min_length=1)


@router.post("/{estimate_id}/lines/{line_id}/confirm")
async def confirm_line(estimate_id: str, line_id: str, body: ConfirmBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    norms = await service.get_norms()
    if body.code not in norms:
        raise HTTPException(400, "Unknown norm code")
    rows = await supa.db_select("estimate_lines", {"id": f"eq.{line_id}", "estimate_id": f"eq.{estimate_id}", "select": "*"})
    if not rows:
        raise HTTPException(404, "Line not found")
    row = rows[0]
    await supa.db_update("estimate_lines", {"id": f"eq.{line_id}"}, {
        "suggested_code": body.code,
        "match_status": "confirmed",
        "included": (row.get("included") is not False) if row.get("gap") else True,
        "confidence": 1,
        "confirmed_by": user.id,
        "confirmed_at": "now()",
    }, returning=False)
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "line.confirm", "line", line_id, {"code": body.code})
    return await service.snapshot(estimate_id, user)


class ManualBody(BaseModel):
    rate: float = Field(ge=0)
    reason: str = Field(min_length=1, max_length=240)


@router.post("/{estimate_id}/lines/{line_id}/manual")
async def manual_rate(estimate_id: str, line_id: str, body: ManualBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    rows = await supa.db_select("estimate_lines", {"id": f"eq.{line_id}", "estimate_id": f"eq.{estimate_id}", "select": "gap"})
    if not rows:
        raise HTTPException(404, "Line not found")
    await supa.db_update("estimate_lines", {"id": f"eq.{line_id}"}, {
        "manual_rate": body.rate,
        "manual_reason": body.reason,
        "match_status": "confirmed",
        "included": True,
        "confirmed_by": user.id,
        "confirmed_at": "now()",
    }, returning=False)
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "line.manual_rate", "line", line_id, {"rate": body.rate})
    return await service.snapshot(estimate_id, user)


class GapBody(BaseModel):
    required: bool


@router.post("/{estimate_id}/lines/{line_id}/gap")
async def set_gap(estimate_id: str, line_id: str, body: GapBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    await supa.db_update("estimate_lines", {"id": f"eq.{line_id}", "estimate_id": f"eq.{estimate_id}", "gap": "eq.true"},
                         {"included": body.required}, returning=False)
    await service.recompute_estimate(estimate_id)
    return await service.snapshot(estimate_id, user)


class DecisionBody(BaseModel):
    choice: str
    note: str = Field(default="", max_length=1000)


@router.post("/{estimate_id}/decision")
async def decide(estimate_id: str, body: DecisionBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    if body.choice not in ("accept", "query", "reject"):
        raise HTTPException(400, "Choice must be accept, query or reject")
    decision = {"choice": body.choice, "note": body.note, "by": user.email, "at_email": user.email}
    await supa.db_update("estimates", {"id": f"eq.{estimate_id}"},
                         {"decision": decision, "status": "decided", "updated_at": "now()"}, returning=False)
    await supa.audit(user.id, user.email, "estimate.decision", "estimate", estimate_id, {"choice": body.choice})
    service.invalidate_portfolio()
    return await service.snapshot(estimate_id, user)


class ConfirmAllBody(BaseModel):
    min_confidence: float = 0.0


@router.post("/{estimate_id}/confirm-all")
async def confirm_all(estimate_id: str, body: ConfirmAllBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    norms = await service.get_norms()
    lines = await supa.db_select("estimate_lines", {
        "estimate_id": f"eq.{estimate_id}",
        "match_status": "eq.needs_review",
        "select": "*",
    })
    count = 0
    for line in lines:
        code = line.get("suggested_code") or ""
        if code not in norms:
            continue
        if float(line.get("confidence") or 0) < body.min_confidence:
            continue
        await supa.db_update("estimate_lines", {"id": f"eq.{line['id']}"}, {
            "match_status": "confirmed",
            "included": True,
            "confirmed_by": user.id,
            "confirmed_at": "now()",
        }, returning=False)
        count += 1
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "line.confirm_all", "estimate", estimate_id, {"count": count})
    return {"snapshot": await service.snapshot(estimate_id, user), "count": count}


class EditBody(BaseModel):
    qty: float | None = None
    unit: str | None = None
    contractor_rate: float | None = None


@router.post("/{estimate_id}/lines/{line_id}/edit")
async def edit_line(estimate_id: str, line_id: str, body: EditBody, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    patch = {k: v for k, v in body.model_dump().items() if v is not None}
    if "contractor_rate" in patch:
        patch["gap"] = False
        patch["contractor_amount"] = None
    if not patch:
        raise HTTPException(400, "Nothing to update")
    await supa.db_update("estimate_lines", {"id": f"eq.{line_id}", "estimate_id": f"eq.{estimate_id}"}, patch, returning=False)
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "line.edit", "line", line_id, patch)
    return await service.snapshot(estimate_id, user)


@router.delete("/{estimate_id}")
async def remove(estimate_id: str, user: CurrentUser = Depends(require_editor)):
    await _owned(estimate_id, user)
    await supa.db_delete("estimate_lines", {"estimate_id": f"eq.{estimate_id}"})
    await supa.db_delete("estimates", {"id": f"eq.{estimate_id}"})
    if supa._direct():
        import asyncio
        from app import pgstore
        await asyncio.to_thread(pgstore.purge_removed_files)
    service.invalidate_portfolio()
    await supa.audit(user.id, user.email, "estimate.delete", "estimate", estimate_id)
    return {"ok": True}


_MIME_BY_EXT = {
    "pdf": "application/pdf",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
    "xls": "application/vnd.ms-excel",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "csv": "text/csv; charset=utf-8",
    "txt": "text/plain; charset=utf-8",
}


def _storage_filename(name: str) -> str:
    raw = str(name or "estimate").strip()
    stem, dot, ext = raw.rpartition(".")
    if not dot:
        stem, ext = raw, ""
    clean_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_-") or "estimate"
    clean_ext = re.sub(r"[^A-Za-z0-9]+", "", ext).lower()
    return f"{clean_stem}.{clean_ext}" if clean_ext else clean_stem


def _content_disposition(name: str) -> str:
    raw = re.sub(r'["\\\r\n]+', "", str(name or "estimate")).strip() or "estimate"
    ascii_fallback = _storage_filename(raw)
    encoded = quote(raw, safe="")
    return f'inline; filename="{ascii_fallback}"; filename*=UTF-8\'\'{encoded}'


async def _load_stored_file(estimate_id: str, user: CurrentUser) -> tuple[str, bytes]:
    rows = await supa.db_select("estimates", {"id": f"eq.{estimate_id}", "select": "title,file_path,created_by"})
    if not rows:
        raise HTTPException(404, "Estimate not found")
    est = rows[0]
    if user.role != "admin" and est.get("created_by") != user.id:
        raise HTTPException(403, "You cannot access this estimate")
    path = est.get("file_path")
    if not path:
        raise HTTPException(404, "No original file stored")
    try:
        data = await supa.storage_download(path)
    except (FileNotFoundError, supa.SupabaseError):
        raise HTTPException(404, "Original file could not be loaded from storage")
    return est.get("title") or "estimate", data


@router.get("/{estimate_id}/file")
async def file_url(estimate_id: str, user: CurrentUser = Depends(current_user)):
    rows = await supa.db_select("estimates", {"id": f"eq.{estimate_id}", "select": "file_path,created_by"})
    if not rows:
        raise HTTPException(404, "Estimate not found")
    if user.role != "admin" and rows[0].get("created_by") != user.id:
        raise HTTPException(403, "You cannot access this estimate")
    path = rows[0].get("file_path")
    if not path:
        raise HTTPException(404, "No original file stored")
    if supa._direct():
        return {"url": f"/api/estimates/{estimate_id}/file/content"}
    return {"url": await supa.storage_signed_url(path)}


@router.post("/{estimate_id}/file")
async def attach_file(
    estimate_id: str,
    file: UploadFile = File(...),
    user: CurrentUser = Depends(require_editor),
):
    await _owned(estimate_id, user)
    settings = get_settings()
    ext = _ext(file.filename or "")
    if ext and ext not in _ALLOWED_EXT:
        raise HTTPException(400, "Use a CSV, Excel, PDF, Word or text file.")
    data = await file.read()
    if not data:
        raise HTTPException(400, "The file is empty.")
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(413, f"The file is larger than {settings.max_upload_mb} MB.")
    storage_name = _storage_filename(file.filename or "estimate")
    path = f"{estimate_id}/{storage_name}"
    await supa.storage_upload(path, data, file.content_type or "application/octet-stream")
    await supa.db_update("estimates", {"id": f"eq.{estimate_id}"}, {"file_path": path, "updated_at": "now()"}, returning=False)
    service.invalidate_portfolio()
    await supa.audit(user.id, user.email, "estimate.attach_file", "estimate", estimate_id, {"filename": file.filename})
    return parsing.preview_file(file.filename or "estimate", data)


@router.get("/{estimate_id}/file/content")
async def file_content(estimate_id: str, user: CurrentUser = Depends(current_user)):
    title, data = await _load_stored_file(estimate_id, user)
    ext = _ext(title)
    media_type = _MIME_BY_EXT.get(ext) or mimetypes.guess_type(title)[0] or "application/octet-stream"
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": _content_disposition(title),
            "Cache-Control": "private, max-age=300",
        },
    )


@router.get("/{estimate_id}/file/preview")
async def file_preview(estimate_id: str, user: CurrentUser = Depends(current_user)):
    title, data = await _load_stored_file(estimate_id, user)
    try:
        return parsing.preview_file(title, data)
    except parsing.ReadError as err:
        raise HTTPException(400, str(err))


@router.post("/{estimate_id}/inspect-stored")
async def inspect_stored(estimate_id: str, user: CurrentUser = Depends(require_editor)):
    title, data = await _load_stored_file(estimate_id, user)
    try:
        return parsing.inspect_file(title, data)
    except parsing.ReadError as err:
        raise HTTPException(400, str(err))


class RemapBody(BaseModel):
    header_at: int | None = None
    header_map: dict | None = None
    sheet: int | str | None = None


@router.post("/{estimate_id}/remap")
async def remap_estimate(estimate_id: str, body: RemapBody, user: CurrentUser = Depends(require_editor)):
    title, data = await _load_stored_file(estimate_id, user)
    override = {
        "header_at": body.header_at,
        "header_map": body.header_map or {},
        "sheet": body.sheet if body.sheet is not None else 0,
    }
    try:
        rows, kind, report = parsing.read_file(title, data, override)
    except parsing.NoLinesError as err:
        raise HTTPException(422, detail={"code": "NO_LINES", "message": str(err)})
    except parsing.ReadError as err:
        raise HTTPException(400, str(err))
    norms = await service.get_norms()
    built = await service.build_lines(rows, norms)
    await supa.db_delete("estimate_lines", {"estimate_id": f"eq.{estimate_id}"})
    for line in built:
        line["estimate_id"] = estimate_id
    await supa.db_insert("estimate_lines", built, returning=False)
    await supa.db_update("estimates", {"id": f"eq.{estimate_id}"}, {"reading": report, "kind": kind}, returning=False)
    await service.recompute_estimate(estimate_id)
    await supa.audit(user.id, user.email, "estimate.remap", "estimate", estimate_id, {"lines": len(built)})
    return await service.snapshot(estimate_id, user)
