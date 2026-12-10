"""Account self-service plus admin-only user management."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field

from app import service, supa
from app.security import CurrentUser, current_user, invalidate_profile, require_admin

router = APIRouter(prefix="/api/users", tags=["users"])


def _temp_password() -> str:
    # Readable but random; comfortably above the auth minimum length.
    return "Kapital-" + secrets.token_urlsafe(6)


class NamePatch(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class NewUser(BaseModel):
    email: EmailStr
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="analyst")


class UserPatch(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    role: str | None = None
    status: str | None = None


def _check_role(role: str) -> None:
    if role not in ("admin", "analyst", "viewer"):
        raise HTTPException(400, "Role must be admin, analyst or viewer")


@router.get("/me")
async def me(user: CurrentUser = Depends(current_user)):
    return user.as_public()


@router.patch("/me")
async def update_me(patch: NamePatch, user: CurrentUser = Depends(current_user)):
    await supa.db_update("profiles", {"id": f"eq.{user.id}"}, {"name": patch.name, "updated_at": "now()"}, returning=False)
    invalidate_profile(user.id)
    await supa.audit(user.id, user.email, "profile.rename", "profile", user.id, {"name": patch.name})
    return {"ok": True}


@router.post("/me/complete-reset")
async def complete_reset(user: CurrentUser = Depends(current_user)):
    """Called after the user sets a new password via Supabase on first login."""
    await supa.db_update("profiles", {"id": f"eq.{user.id}"}, {"must_reset": False, "updated_at": "now()"}, returning=False)
    invalidate_profile(user.id)
    await supa.audit(user.id, user.email, "profile.reset_password", "profile", user.id)
    return {"ok": True}


@router.get("")
async def list_users(admin: CurrentUser = Depends(require_admin)):
    restored: list[dict] = []
    if supa._direct():
        import asyncio
        import logging
        from app import pgstore
        log = logging.getLogger("uvicorn.error")
        try:
            await asyncio.to_thread(pgstore.ensure_known_profiles)
        except Exception:
            log.exception("could not restore missing profiles")
        try:
            restored = await asyncio.to_thread(pgstore.restore_audited_logins)
        except Exception:
            log.exception("could not restore audited logins")
            restored = []
        for item in restored:
            await supa.audit(admin.id, admin.email, "user.restore", "profile", "", {"email": item["email"], "role": item["role"]})
    rows = await supa.db_select("profiles", {"select": "id,email,name,role,status,must_reset,created_at", "order": "created_at.desc"})
    return {"users": rows, "restored": restored}


@router.post("")
async def create_user(body: NewUser, admin: CurrentUser = Depends(require_admin)):
    _check_role(body.role)
    email = body.email.lower()
    existing = await supa.db_select("profiles", {"email": f"eq.{email}", "select": "id"})
    if existing:
        raise HTTPException(409, "A user with this email already exists")
    password = _temp_password()
    try:
        auth_user = await supa.create_auth_user(email, password, {"name": body.name})
    except supa.SupabaseError as err:
        raise HTTPException(err.status if err.status in (400, 409, 422) else 502, "Could not create the account")
    await supa.db_insert("profiles", {
        "id": auth_user["id"],
        "email": email,
        "name": body.name,
        "role": body.role,
        "status": "active",
        "must_reset": True,
        "created_by": admin.id,
    }, returning=False)
    await supa.audit(admin.id, admin.email, "user.create", "profile", auth_user["id"], {"email": email, "role": body.role})
    return {"id": auth_user["id"], "email": email, "temp_password": password}


@router.patch("/{user_id}")
async def update_user(user_id: str, patch: UserPatch, admin: CurrentUser = Depends(require_admin)):
    changes: dict = {}
    if patch.name is not None:
        changes["name"] = patch.name
    if patch.role is not None:
        _check_role(patch.role)
        changes["role"] = patch.role
    if patch.status is not None:
        if patch.status not in ("active", "disabled"):
            raise HTTPException(400, "Status must be active or disabled")
        changes["status"] = patch.status
    if not changes:
        raise HTTPException(400, "Nothing to update")
    if user_id == admin.id and (changes.get("role") == "viewer" or changes.get("status") == "disabled"):
        raise HTTPException(400, "You cannot lock yourself out")
    changes["updated_at"] = "now()"
    await supa.db_update("profiles", {"id": f"eq.{user_id}"}, changes, returning=False)
    invalidate_profile(user_id)
    service.invalidate_portfolio()
    await supa.audit(admin.id, admin.email, "user.update", "profile", user_id, changes)
    return {"ok": True}


@router.delete("/{user_id}")
async def delete_user(user_id: str, admin: CurrentUser = Depends(require_admin)):
    if user_id == admin.id:
        raise HTTPException(400, "You cannot remove your own account")
    if not supa._direct():
        raise HTTPException(501, "Removing an account needs the direct database connection")
    import asyncio
    from app import pgstore
    try:
        email = await asyncio.to_thread(pgstore.delete_login, user_id, admin.id, admin.email)
    except ValueError as err:
        if str(err) == "last-admin":
            raise HTTPException(400, "The last admin cannot be removed") from err
        raise
    if not email:
        raise HTTPException(404, "User not found")
    invalidate_profile(user_id)
    return {"ok": True, "email": email}


@router.post("/{user_id}/reset-password")
async def reset_password(user_id: str, admin: CurrentUser = Depends(require_admin)):
    password = _temp_password()
    try:
        await supa.update_auth_user(user_id, {"password": password})
    except supa.SupabaseError:
        raise HTTPException(502, "Could not reset the password")
    await supa.db_update("profiles", {"id": f"eq.{user_id}"}, {"must_reset": True, "updated_at": "now()"}, returning=False)
    invalidate_profile(user_id)
    await supa.audit(admin.id, admin.email, "user.reset_password", "profile", user_id)
    return {"temp_password": password}
