from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "Mini-PaaS Engine"
    API_V1_STR: str = "/api/v1"
    CORS_ORIGINS: list[str] = ["http://localhost:3000"]

    DATABASE_URL: str = "postgresql+psycopg://minipaas:minipaas_dev_password@127.0.0.1:5444/minipaas"
    REDIS_URL: str = "redis://localhost:6379/0"
    BETTER_AUTH_URL: str = "http://localhost:3000"
    BASE_DOMAIN: str = "localhost"
    CONTAINER_BOOT_TIMEOUT_SECONDS: int = 900
    BUILD_TIMEOUT_SECONDS: int = 1200
    ENV_ENCRYPTION_KEY: str = "minipaas-dev-aes-256-gcm-master-key-change-in-prod"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
