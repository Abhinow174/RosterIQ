from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import SecretStr


class Settings(BaseSettings):
    app_name: str = "RosterIQ"
    app_env: str = "development"
    frontend_url: str = "http://localhost:3000"

    supabase_url: str
    supabase_publishable_key: str
    supabase_secret_key: SecretStr
    roster_admin_key: SecretStr | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore"
    )


settings = Settings()
