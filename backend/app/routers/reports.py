"""Downloadable blank template and completed check report in CSV/Excel/PDF/Word."""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from app import service
from app.engine import reports
from app.security import CurrentUser, current_user

router = APIRouter(tags=["reports"])


def _safe(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "-", name).strip("-") or "report"


def _response(data: bytes, filename: str, fmt: str) -> Response:
    media_type, ext = reports.FORMATS[fmt]
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}.{ext}"'},
    )


@router.get("/api/template")
async def template(fmt: str = Query("xlsx", alias="format"), user: CurrentUser = Depends(current_user)):
    if fmt not in reports.TEMPLATE_BUILDERS:
        raise HTTPException(400, "Format must be csv, xlsx, pdf or docx")
    data = reports.TEMPLATE_BUILDERS[fmt]()
    return _response(data, "estimate-template", fmt)


@router.get("/api/estimates/{estimate_id}/report")
async def report(
    estimate_id: str,
    fmt: str = Query("pdf", alias="format"),
    lang: str = Query("en"),
    user: CurrentUser = Depends(current_user),
):
    if fmt not in reports.REPORT_BUILDERS:
        raise HTTPException(400, "Format must be csv, xlsx, pdf or docx")
    snap = await service.snapshot(estimate_id, user)
    if snap is None:
        raise HTTPException(404, "Estimate not found")
    data = reports.REPORT_BUILDERS[fmt](snap, lang)
    base = _safe(snap["title_en"].rsplit(".", 1)[0]) + "-check"
    return _response(data, base, fmt)
