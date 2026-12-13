"""Supabase database client initialization and configuration helpers."""

from __future__ import annotations

import os
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv
from postgrest import SyncPostgrestClient

_ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
_LOCAL_ENV = Path(__file__).resolve().parent / ".env"
if _ROOT_ENV.exists():
    load_dotenv(dotenv_path=_ROOT_ENV, override=False)
if _LOCAL_ENV.exists():
    load_dotenv(dotenv_path=_LOCAL_ENV, override=False)
load_dotenv(override=False)


class DatabaseNotConfiguredError(RuntimeError):
    """Raised when required Supabase environment variables are missing or placeholders."""


class _CompatAuth:
    """Lightweight GoTrue /auth/v1/user client used if supabase-auth native crypto DLL is blocked."""

    def __init__(self, url: str, api_key: str) -> None:
        self._url = url.rstrip("/")
        self._api_key = api_key

    def get_user(self, jwt: str) -> SimpleNamespace:
        resp = httpx.get(
            f"{self._url}/auth/v1/user",
            headers={"apikey": self._api_key, "Authorization": f"Bearer {jwt}"},
            timeout=15.0,
        )
        if resp.status_code != 200:
            raise PermissionError("Invalid or expired access token.")
        data = resp.json()
        return SimpleNamespace(
            user=SimpleNamespace(
                id=data.get("id"),
                email=data.get("email"),
                user_metadata=data.get("user_metadata") or {},
            )
        )


class _CompatSupabaseClient:
    """Fallback Supabase wrapper using postgrest-py + httpx when cryptography DLLs are blocked."""

    def __init__(self, url: str, api_key: str) -> None:
        base = url.rstrip("/")
        headers = {"apikey": api_key}
        if not api_key.startswith(("sb_publishable_", "sb_secret_")):
            headers["Authorization"] = f"Bearer {api_key}"
        self.postgrest = SyncPostgrestClient(
            base_url=f"{base}/rest/v1",
            headers=headers,
        )
        self.auth = _CompatAuth(base, api_key)

    def table(self, table_name: str) -> Any:
        return self.postgrest.from_(table_name)

    def rpc(self, fn_name: str, params: Optional[dict[str, Any]] = None) -> Any:
        return self.postgrest.rpc(fn_name, params or {})


def _build_client(url: str, key: str) -> Any:
    try:
        from supabase import create_client

        return create_client(url, key)
    except ImportError:
        return _CompatSupabaseClient(url, key)


def _is_configured_value(value: Optional[str]) -> bool:
    if not value:
        return False
    lowered = value.strip().lower()
    placeholders = (
        "your-project-ref",
        "your-supabase-anon-key",
        "your-supabase-service-role-key",
        "changeme",
    )
    return bool(lowered) and not any(token in lowered for token in placeholders)


def get_supabase_url() -> str:
    url = os.getenv("SUPABASE_URL", "").strip()
    if not _is_configured_value(url):
        raise DatabaseNotConfiguredError(
            "SUPABASE_URL is not configured. Copy .env.example to .env and set your Supabase Project URL."
        )
    return url


def get_supabase_anon_key() -> str:
    key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    if not _is_configured_value(key):
        raise DatabaseNotConfiguredError(
            "SUPABASE_ANON_KEY is not configured. Copy .env.example to .env and set your Supabase anon key."
        )
    return key


def get_supabase_service_key() -> str:
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if _is_configured_value(key):
        return key
    return get_supabase_anon_key()


def has_service_role_key() -> bool:
    return _is_configured_value(os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""))


_THREAD_LOCAL = threading.local()


def _get_thread_client(url: str, key: str, slot: str) -> Any:
    cache: dict[tuple[str, str, str], Any] = getattr(_THREAD_LOCAL, "clients", {})
    cache_key = (slot, url, key)
    client = cache.get(cache_key)
    if client is None:
        client = _build_client(url, key)
        cache[cache_key] = client
        _THREAD_LOCAL.clients = cache
    return client


def get_supabase_client() -> Any:
    """Return thread-local Supabase client using service role key (or anon fallback)."""
    return _get_thread_client(get_supabase_url(), get_supabase_service_key(), "service")


def get_supabase_auth_client() -> Any:
    """Return thread-local Supabase client with anon key for JWT verification."""
    return _get_thread_client(get_supabase_url(), get_supabase_anon_key(), "auth")


def get_scoped_client(access_token: Optional[str] = None) -> Any:
    """Return service client when available, otherwise an anon client authorized with caller JWT."""
    if has_service_role_key() or not access_token:
        return get_supabase_client()
    client = _build_client(get_supabase_url(), get_supabase_anon_key())
    client.postgrest.auth(access_token)
    return client


def is_supabase_configured() -> bool:
    try:
        get_supabase_url()
        get_supabase_anon_key()
        return True
    except DatabaseNotConfiguredError:
        return False


def get_cors_origins() -> list[str]:
    raw = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080,http://127.0.0.1:8080",
    )
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return origins or ["*"]


def get_storage_bucket() -> str:
    return os.getenv("SUPABASE_STORAGE_BUCKET", "sports-media").strip() or "sports-media"


def get_supabase_project_ref() -> Optional[str]:
    """Extract the Supabase project reference (e.g. 'znmttolxnbmujftedhqy') from SUPABASE_URL or DATABASE_URL."""
    try:
        host = urlparse(get_supabase_url()).hostname or ""
        if host.endswith(".supabase.co"):
            return host.split(".")[0] or None
    except DatabaseNotConfiguredError:
        pass
    db_url = os.getenv("DATABASE_URL", "").strip()
    if db_url:
        host = urlparse(db_url).hostname or ""
        if host.startswith("db.") and host.endswith(".supabase.co"):
            parts = host.split(".")
            if len(parts) >= 4:
                return parts[1]
    return None


def get_db_host() -> Optional[str]:
    """Return the PostgreSQL database host for the configured Supabase project (never includes passwords)."""
    db_url = os.getenv("DATABASE_URL", "").strip()
    if db_url:
        parsed_host = urlparse(db_url).hostname
        if parsed_host and "your-project-ref" not in parsed_host:
            return parsed_host
    ref = get_supabase_project_ref()
    return f"db.{ref}.supabase.co" if ref else None
