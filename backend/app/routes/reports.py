from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from app.auth import User, get_current_user
from app.db import audit
from app.reports import build_report, build_template

router = APIRouter(tags=["reports"])


@router.get("/api/templates/{fmt}")
def template(fmt: Literal["xlsx", "csv", "pdf", "docx"], _: Annotated[User, Depends(get_current_user)]):
    try:
        data, filename, content_type = build_template(fmt)
    except ValueError as err:
        raise HTTPException(400, str(err)) from err
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/api/estimates/{estimate_id}/report")
def report(
    estimate_id: str,
    user: Annotated[User, Depends(get_current_user)],
    fmt: Literal["xlsx", "csv", "pdf", "docx"] = Query("xlsx"),
    lang: Literal["en", "az"] = Query("en"),
):
    try:
        data, filename, content_type = build_report(estimate_id, fmt, lang)
    except ValueError as err:
        raise HTTPException(404 if "not found" in str(err).lower() else 400, str(err)) from err
    audit(user.id, user.email, "report.download", "estimate", estimate_id, {"fmt": fmt})
    return Response(
        content=data,
        media_type=content_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
