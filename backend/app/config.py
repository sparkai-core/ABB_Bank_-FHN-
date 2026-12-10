from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    supabase_url: str = ""
    supabase_anon_key: str = ""
    # Accept either name from env / docs.
    supabase_service_role_key: str = ""
    supabase_service_key: str = ""
    supabase_jwt_secret: str = ""
    database_url: str = ""
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"
    max_upload_mb: int = 25
    storage_bucket: str = "estimates"
    admin_bootstrap_email: str = "admin@kapitalbank.az"
    admin_bootstrap_password: str = "Admin123!"
    admin_bootstrap_name: str = "Kapital Admin"
    rate_limit: str = "120/minute"

    def model_post_init(self, __context) -> None:
        if not self.supabase_service_key and self.supabase_service_role_key:
            object.__setattr__(self, "supabase_service_key", self.supabase_service_role_key)
        if not self.supabase_service_role_key and self.supabase_service_key:
            object.__setattr__(self, "supabase_service_role_key", self.supabase_service_key)

    @property
    def use_direct_db(self) -> bool:
        return bool(self.database_url) and not self.supabase_service_key

    @property
    def origins(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]

    @property
    def rest_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/rest/v1"

    @property
    def auth_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/auth/v1"

    @property
    def storage_url(self) -> str:
        return f"{self.supabase_url.rstrip('/')}/storage/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()
