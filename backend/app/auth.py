"""Verify Supabase JWTs and resolve the caller's profile."""

from dataclasses import dataclass
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings
from app.db import get_supabase

bearer = HTTPBearer(auto_error=False)


@dataclass
class User:
    id: str
    email: str
    name: str
    role: str
    status: str
    must_reset: bool

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def can_write(self) -> bool:
        return self.role in {"admin", "analyst"} and self.status == "active"


def _decode(token: str) -> dict:
    settings = get_settings()
    if not settings.supabase_jwt_secret:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "JWT secret is not configured")
    try:
        return jwt.decode(
            token,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
    except jwt.PyJWTError as err:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired session") from err


def get_current_user(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required")
    payload = _decode(credentials.credentials)
    user_id = payload.get("sub")
    email = (payload.get("email") or "").lower()
    if not user_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    result = get_supabase().table("profiles").select("*").eq("id", user_id).limit(1).execute()
    rows = result.data or []
    if not rows:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Profile not found")
    profile = rows[0]
    if profile.get("status") != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")
    return User(
        id=profile["id"],
        email=profile.get("email") or email,
        name=profile.get("name") or email,
        role=profile.get("role") or "viewer",
        status=profile.get("status") or "active",
        must_reset=bool(profile.get("must_reset")),
    )


def require_admin(user: Annotated[User, Depends(get_current_user)]) -> User:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin only")
    return user


def require_writer(user: Annotated[User, Depends(get_current_user)]) -> User:
    if not user.can_write:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Write access required")
    return user
