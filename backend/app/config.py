from pydantic_settings import BaseSettings
from functools import lru_cache


class Settings(BaseSettings):
    supabase_url: str
    supabase_service_role_key: str
    supabase_jwt_secret: str
    huggingface_api_key: str
    upload_dir: str = "./uploads"
    # Local only: accept API calls without JWT when X-CatchUp-Dev-Role is sent (matches frontend dev bypass).
    dev_bypass_auth: bool = False

    class Config:
        env_file = ".env"


@lru_cache
def get_settings() -> Settings:
    return Settings()
