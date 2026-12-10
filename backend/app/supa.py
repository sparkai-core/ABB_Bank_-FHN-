"""Server-side Supabase access over HTTP.

All DB, storage and admin calls use the service-role key and therefore bypass RLS;
authorization is enforced in the API layer. User tokens are only ever verified,
never trusted blindly.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx

from app.config import get_settings

_client: httpx.AsyncClient | None = None
_user_cache: dict[str, tuple[float, dict]] = {}
_USER_TTL = 60.0


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=30)
    return _client


async def aclose() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None
    if _direct():
        from app import pgstore
        await asyncio.to_thread(pgstore.close_pool)


def _service_headers(extra: dict | None = None) -> dict:
    s = get_settings()
    headers = {
        "apikey": s.supabase_service_key,
        "Authorization": f"Bearer {s.supabase_service_key}",
        "Content-Type": "application/json",
    }
    if extra:
        headers.update(extra)
    return headers


class SupabaseError(Exception):
    def __init__(self, status: int, detail: str):
        self.status = status
        self.detail = detail
        super().__init__(detail)


# ---------------------------------------------------------------- auth

async def verify_token(token: str) -> dict | None:
    """Return the auth user for a bearer token, or None if invalid. Cached briefly."""
    if not token:
        return None
    now = time.time()
    cached = _user_cache.get(token)
    if cached and cached[0] > now:
        return cached[1]
    s = get_settings()
    resp = await client().get(
        f"{s.auth_url}/user",
        headers={"apikey": s.supabase_anon_key, "Authorization": f"Bearer {token}"},
    )
    if resp.status_code != 200:
        return None
    user = resp.json()
    _user_cache[token] = (now + _USER_TTL, user)
    return user


async def create_auth_user(email: str, password: str, metadata: dict | None = None) -> dict:
    if _direct():
        from app import pgstore
        try:
            return pgstore.create_auth_user(email, password, metadata)
        except ValueError as err:
            raise SupabaseError(409, str(err)) from err
    s = get_settings()
    resp = await client().post(
        f"{s.auth_url}/admin/users",
        headers=_service_headers(),
        json={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": metadata or {},
        },
    )
    if resp.status_code not in (200, 201):
        raise SupabaseError(resp.status_code, resp.text)
    return resp.json()


async def update_auth_user(user_id: str, patch: dict) -> dict:
    if _direct() and patch.get("password"):
        from app import pgstore
        pgstore.set_password(user_id, patch["password"])
        return {"id": user_id}
    s = get_settings()
    resp = await client().put(
        f"{s.auth_url}/admin/users/{user_id}",
        headers=_service_headers(),
        json=patch,
    )
    if resp.status_code != 200:
        raise SupabaseError(resp.status_code, resp.text)
    return resp.json()


# ---------------------------------------------------------------- database

def _direct() -> bool:
    return get_settings().use_direct_db


async def db_select(table: str, params: dict | None = None) -> list[dict]:
    if _direct():
        from app import pgstore
        return await asyncio.to_thread(pgstore.select, table, params)
    s = get_settings()
    resp = await client().get(f"{s.rest_url}/{table}", headers=_service_headers(), params=params or {})
    if resp.status_code != 200:
        raise SupabaseError(resp.status_code, resp.text)
    return resp.json()


async def db_insert(table: str, rows: Any, returning: bool = True) -> list[dict]:
    if _direct():
        from app import pgstore
        return await asyncio.to_thread(pgstore.insert, table, rows, returning)
    s = get_settings()
    prefer = "return=representation" if returning else "return=minimal"
    resp = await client().post(
        f"{s.rest_url}/{table}",
        headers=_service_headers({"Prefer": prefer}),
        json=rows,
    )
    if resp.status_code not in (200, 201):
        raise SupabaseError(resp.status_code, resp.text)
    return resp.json() if returning else []


async def db_update(table: str, filters: dict, patch: dict, returning: bool = True) -> list[dict]:
    if _direct():
        from app import pgstore
        return await asyncio.to_thread(pgstore.update, table, filters, patch, returning)
    s = get_settings()
    prefer = "return=representation" if returning else "return=minimal"
    resp = await client().patch(
        f"{s.rest_url}/{table}",
        headers=_service_headers({"Prefer": prefer}),
        params=filters,
        json=patch,
    )
    if resp.status_code not in (200, 204):
        raise SupabaseError(resp.status_code, resp.text)
    return resp.json() if returning and resp.content else []


async def db_delete(table: str, filters: dict) -> None:
    if _direct():
        from app import pgstore
        await asyncio.to_thread(pgstore.delete, table, filters)
        return
    s = get_settings()
    resp = await client().delete(f"{s.rest_url}/{table}", headers=_service_headers(), params=filters)
    if resp.status_code not in (200, 204):
        raise SupabaseError(resp.status_code, resp.text)


# ---------------------------------------------------------------- storage

async def storage_upload(path: str, data: bytes, content_type: str) -> str:
    if _direct():
        from app import pgstore
        return await asyncio.to_thread(pgstore.save_blob, path, data, content_type)
    s = get_settings()
    resp = await client().post(
        f"{s.storage_url}/object/{s.storage_bucket}/{path}",
        headers=_service_headers({"Content-Type": content_type, "x-upsert": "true"}),
        content=data,
    )
    if resp.status_code not in (200, 201):
        raise SupabaseError(resp.status_code, resp.text)
    return path


async def storage_signed_url(path: str, expires_in: int = 300) -> str:
    s = get_settings()
    resp = await client().post(
        f"{s.storage_url}/object/sign/{s.storage_bucket}/{path}",
        headers=_service_headers(),
        json={"expiresIn": expires_in},
    )
    if resp.status_code != 200:
        raise SupabaseError(resp.status_code, resp.text)
    signed = resp.json().get("signedURL", "")
    return f"{s.storage_url}{signed}" if signed.startswith("/") else signed


async def storage_download(path: str) -> bytes:
    if _direct():
        from app import pgstore
        return await asyncio.to_thread(pgstore.load_blob, path)
    s = get_settings()
    resp = await client().get(
        f"{s.storage_url}/object/{s.storage_bucket}/{path}",
        headers=_service_headers(),
    )
    if resp.status_code != 200:
        raise SupabaseError(resp.status_code, resp.text)
    return resp.content


# ---------------------------------------------------------------- audit

async def audit(actor: str | None, email: str, action: str, entity: str = "", entity_id: str = "", detail: dict | None = None) -> None:
    try:
        await db_insert(
            "audit_logs",
            {"actor": actor, "actor_email": email, "action": action, "entity": entity,
             "entity_id": str(entity_id), "detail": detail},
            returning=False,
        )
    except SupabaseError:
        # Audit must never break a request.
        pass
