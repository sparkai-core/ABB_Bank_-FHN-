from functools import lru_cache

from supabase import Client, create_client

from app.config import get_settings


@lru_cache
def get_supabase() -> Client:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")
    return create_client(settings.supabase_url, settings.supabase_service_role_key)


def audit(actor_id: str | None, actor_email: str, action: str, entity: str = "", entity_id: str = "", detail: dict | None = None):
    get_supabase().table("audit_logs").insert({
        "actor": actor_id,
        "actor_email": actor_email or "",
        "action": action,
        "entity": entity,
        "entity_id": str(entity_id or ""),
        "detail": detail or {},
    }).execute()
