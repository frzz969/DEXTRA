"""Konfigurasi runtime DEXTRA v2.

Dibaca dari environment setiap kali dipakai, bukan saat modul dimuat, supaya
rotasi token dan perubahan DATABASE_URL tidak menuntut restart proses.
"""
from __future__ import annotations

import os
from dataclasses import dataclass


def _env(name: str, default: str) -> str:
    value = os.environ.get(name)
    return default if value is None or value == "" else value


@dataclass(frozen=True)
class Settings:
    database_url: str
    agent_token: str
    ops_token: str
    allowed_origins: tuple[str, ...]
    environment: str
    google_client_id: str
    google_client_secret: str
    google_redirect_uri: str

    # --- P8: sesi manusia ---
    session_cookie_name: str
    csrf_cookie_name: str
    #: Batas absolut. Tidak pernah diperpanjang oleh aktivitas.
    session_absolute_minutes: int
    #: Batas idle. Diperpanjang saat sesi dipakai.
    session_idle_minutes: int
    #: Cookie `Secure` hanya dimatikan di lingkungan pengembangan lokal.
    cookie_secure: bool
    login_max_failures: int
    login_window_minutes: int
    login_lock_minutes: int
    mfa_issuer: str
    mfa_encryption_key: str

    # --- P9 lanjutan: pengikatan tenant untuk token gateway lama ---
    #: Slug tenant yang diwakili `DEXTRA_AGENT_TOKEN` / `DEXTRA_OPS_TOKEN`.
    #: Kosong = tidak terikat; token lalu tidak bisa menyentuh data ber-tenant.
    legacy_tenant_slug: str

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def is_development(self) -> bool:
        return self.environment.strip().lower() in ("development", "test")


_DEV_AGENT_TOKEN = "agent-dev-token"
_DEV_OPS_TOKEN = "ops-dev-token"


_DEV_TOKEN_ENVS = frozenset({"development", "local", "test"})


def _validate_production_secrets(environment: str, agent_token: str, ops_token: str) -> None:
    """Fail closed: token dev hanya boleh dengan env lokal eksplisit.

    Env kosong, tidak diset, atau nilai lain (staging/production/salah eja)
    menolak token default dev; token eksplisit selalu lolos.
    """
    if environment.strip().lower() in _DEV_TOKEN_ENVS:
        return
    problems = []
    if agent_token == _DEV_AGENT_TOKEN:
        problems.append("DEXTRA_AGENT_TOKEN masih default dev")
    if ops_token == _DEV_OPS_TOKEN:
        problems.append("DEXTRA_OPS_TOKEN masih default dev")
    if problems:
        raise RuntimeError(
            "A23: token gateway memakai default dev ("
            + "; ".join(problems)
            + ") tetapi DEXTRA_ENV bukan development/local/test eksplisit. "
            + "Set env eksplisit sebelum start; default dev tidak boleh dipakai di luar lingkungan lokal."
        )


def get_settings() -> Settings:
    raw_origins = _env(
        "DEXTRA_ALLOWED_ORIGINS",
        "http://127.0.0.1:8899,http://localhost:8899,http://127.0.0.1:3000,http://localhost:3000",
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())
    # Kosong bila tidak diset: unset bukan development. Validator memakai
    # nilai resolved yang sama, jadi display, cookie default, dan gerbang
    # token tidak bisa berbeda soal env mana yang berlaku.
    environment = _env("DEXTRA_ENV", "").strip().lower()
    _validate_production_secrets(
        environment,
        _env("DEXTRA_AGENT_TOKEN", _DEV_AGENT_TOKEN),
        _env("DEXTRA_OPS_TOKEN", _DEV_OPS_TOKEN),
    )
    return Settings(
        database_url=_env("DATABASE_URL", "sqlite+pysqlite:///./data/dextra-v2.db"),
        agent_token=_env("DEXTRA_AGENT_TOKEN", _DEV_AGENT_TOKEN),
        ops_token=_env("DEXTRA_OPS_TOKEN", _DEV_OPS_TOKEN),
        allowed_origins=origins,
        environment=environment,
        google_client_id=_env("GOOGLE_CLIENT_ID", ""),
        google_client_secret=_env("GOOGLE_CLIENT_SECRET", ""),
        google_redirect_uri=_env("GOOGLE_REDIRECT_URI", "http://127.0.0.1:8000/api/v1/auth/google/callback"),
        session_cookie_name=_env("DEXTRA_SESSION_COOKIE", "dextra_session"),
        csrf_cookie_name=_env("DEXTRA_CSRF_COOKIE", "dextra_csrf"),
        session_absolute_minutes=int(_env("DEXTRA_SESSION_ABSOLUTE_MINUTES", "720")),
        session_idle_minutes=int(_env("DEXTRA_SESSION_IDLE_MINUTES", "30")),
        # Default aman: `Secure` aktif kecuali eksplisit di lingkungan lokal.
        cookie_secure=_env(
            "DEXTRA_COOKIE_SECURE",
            "false" if environment in ("development", "test") else "true",
        ).lower()
        in ("1", "true", "yes", "on"),
        login_max_failures=int(_env("DEXTRA_LOGIN_MAX_FAILURES", "5")),
        login_window_minutes=int(_env("DEXTRA_LOGIN_WINDOW_MINUTES", "15")),
        login_lock_minutes=int(_env("DEXTRA_LOGIN_LOCK_MINUTES", "15")),
        mfa_issuer=_env("DEXTRA_MFA_ISSUER", "DEXTRA"),
        mfa_encryption_key=_env("DEXTRA_MFA_KEY", ""),
        legacy_tenant_slug=_env("DEXTRA_LEGACY_TENANT", "").strip(),
    )
