from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.auth import User, get_current_user, require_admin
from app.config import get_settings
from app.db import audit, get_supabase
from app.models import SettingsBody

router = APIRouter(tags=["settings"])


@router.get("/api/settings")
def get_all_settings(user: Annotated[User, Depends(get_current_user)]):
    rows = get_supabase().table("app_settings").select("key,value,updated_at").execute().data or []
    settings = get_settings()
    return {
        "settings": {row["key"]: row["value"] for row in rows},
        "integrations": {
            "openai": bool(settings.openai_api_key),
            "supabase": bool(settings.supabase_url),
        },
        "role": user.role,
    }


@router.put("/api/settings/{key}")
def put_setting(key: str, body: SettingsBody, admin: Annotated[User, Depends(require_admin)]):
    if key not in {"prefs", "branding", "integrations"}:
        raise HTTPException(400, "Unknown settings key")
    get_supabase().table("app_settings").upsert({
        "key": key,
        "value": body.value,
        "updated_by": admin.id,
    }).execute()
    audit(admin.id, admin.email, "settings.update", "app_settings", key, body.value)
    return {"ok": True}
