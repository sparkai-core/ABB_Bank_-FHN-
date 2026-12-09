from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.auth import User, require_admin
from app.db import get_supabase

router = APIRouter(tags=["audit"])


@router.get("/api/audit")
def audit_logs(_: Annotated[User, Depends(require_admin)], limit: int = Query(100, ge=1, le=500)):
    result = get_supabase().table("audit_logs").select("*").order("at", desc=True).limit(limit).execute()
    return {"logs": result.data or []}
