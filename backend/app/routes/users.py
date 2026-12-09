from __future__ import annotations

import secrets
import string
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.auth import User, get_current_user, require_admin
from app.db import audit, get_supabase
from app.models import CreateUserBody, PasswordResetBody

router = APIRouter(tags=["users"])


def _temp_password(length: int = 10) -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length)) + "1!"


@router.get("/api/me")
def me(user: Annotated[User, Depends(get_current_user)]):
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "status": user.status,
        "must_reset": user.must_reset,
    }


@router.post("/api/me/password")
def reset_own_password(body: PasswordResetBody, user: Annotated[User, Depends(get_current_user)]):
    sb = get_supabase()
    sb.auth.admin.update_user_by_id(user.id, {"password": body.password})
    sb.table("profiles").update({"must_reset": False}).eq("id", user.id).execute()
    audit(user.id, user.email, "password.reset", "profile", user.id)
    return {"ok": True}


@router.get("/api/users")
def list_users(_: Annotated[User, Depends(require_admin)]):
    result = get_supabase().table("profiles").select("id,email,name,role,status,must_reset,created_at").order("created_at").execute()
    return {"users": result.data or []}


@router.post("/api/users")
def create_user(body: CreateUserBody, admin: Annotated[User, Depends(require_admin)]):
    sb = get_supabase()
    email = body.email.lower().strip()
    existing = sb.table("profiles").select("id").eq("email", email).limit(1).execute().data
    if existing:
        raise HTTPException(400, "A user with this email already exists")
    password = body.password or _temp_password()
    created = sb.auth.admin.create_user({
        "email": email,
        "password": password,
        "email_confirm": True,
        "user_metadata": {"name": body.name},
    })
    user_id = created.user.id
    sb.table("profiles").upsert({
        "id": user_id,
        "email": email,
        "name": body.name.strip(),
        "role": body.role,
        "status": "active",
        "must_reset": True,
        "created_by": admin.id,
    }).execute()
    audit(admin.id, admin.email, "user.create", "profile", user_id, {"email": email, "role": body.role})
    return {"id": user_id, "email": email, "name": body.name, "role": body.role, "temp_password": password}


@router.post("/api/users/{user_id}/disable")
def disable_user(user_id: str, admin: Annotated[User, Depends(require_admin)]):
    if user_id == admin.id:
        raise HTTPException(400, "You cannot disable your own account")
    sb = get_supabase()
    sb.table("profiles").update({"status": "disabled"}).eq("id", user_id).execute()
    sb.auth.admin.update_user_by_id(user_id, {"ban_duration": "876000h"})
    audit(admin.id, admin.email, "user.disable", "profile", user_id)
    return {"ok": True}


@router.post("/api/users/{user_id}/enable")
def enable_user(user_id: str, admin: Annotated[User, Depends(require_admin)]):
    sb = get_supabase()
    sb.table("profiles").update({"status": "active"}).eq("id", user_id).execute()
    sb.auth.admin.update_user_by_id(user_id, {"ban_duration": "none"})
    audit(admin.id, admin.email, "user.enable", "profile", user_id)
    return {"ok": True}
