"""Authentication and role dependencies for the API."""

from __future__ import annotations

import time

from fastapi import Depends, Header, HTTPException, status

from app import supa

_profile_cache: dict[str, tuple[float, dict]] = {}
_PROFILE_TTL = 30.0


def invalidate_profile(user_id: str | None = None) -> None:
    if user_id:
        _profile_cache.pop(user_id, None)
    else:
        _profile_cache.clear()


class CurrentUser:
    def __init__(self, auth_user: dict, profile: dict):
        self.id: str = auth_user["id"]
        self.email: str = auth_user.get("email", "")
        self.profile = profile
        self.role: str = profile.get("role", "analyst")
        self.name: str = profile.get("name", "")
        self.status: str = profile.get("status", "active")
        self.must_reset: bool = bool(profile.get("must_reset"))

    def as_public(self) -> dict:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "status": self.status,
            "must_reset": self.must_reset,
        }


def _bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    return authorization.split(" ", 1)[1].strip()


async def current_user(authorization: str | None = Header(default=None)) -> CurrentUser:
    token = _bearer(authorization)
    auth_user = await supa.verify_token(token)
    if not auth_user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session")
    uid = auth_user["id"]
    now = time.time()
    cached = _profile_cache.get(uid)
    if cached and cached[0] > now:
        profile = cached[1]
    else:
        rows = await supa.db_select("profiles", {"id": f"eq.{uid}", "select": "*"})
        if not rows:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "No profile for this account")
        profile = rows[0]
        _profile_cache[uid] = (now + _PROFILE_TTL, profile)
    if profile.get("status") != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is disabled")
    return CurrentUser(auth_user, profile)


async def require_admin(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin access required")
    return user


async def require_editor(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    """Analysts and admins may change data; viewers are read-only."""
    if user.role not in ("admin", "analyst"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to change this")
    return user
