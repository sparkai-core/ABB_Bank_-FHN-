from fastapi import APIRouter

from app.config import get_settings

router = APIRouter(tags=["health"])


@router.get("/api/health")
def health():
    settings = get_settings()
    return {
        "ok": True,
        "openai": bool(settings.openai_api_key),
        "supabase": bool(settings.supabase_url and settings.supabase_service_role_key),
    }
