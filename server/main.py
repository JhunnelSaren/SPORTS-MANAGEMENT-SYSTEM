"""FastAPI entrypoint assembling CORS and modular route handlers."""

from __future__ import annotations

import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

if __package__:
    from .database import get_cors_origins
    from .dependencies import (
        AuthUser,
        get_current_user,
        get_db,
        get_optional_user,
        require_roles,
    )
    from .routers import (
        announcements,
        athletes,
        auth,
        equipment,
        matches,
        reports,
        scoring,
        sports,
        standings,
        tabulation,
        teams,
        venues,
    )
else:
    _SERVER_DIR = str(Path(__file__).resolve().parent)
    if _SERVER_DIR not in sys.path:
        sys.path.insert(0, _SERVER_DIR)
    from database import get_cors_origins
    from dependencies import (
        AuthUser,
        get_current_user,
        get_db,
        get_optional_user,
        require_roles,
    )
    from routers import (
        announcements,
        athletes,
        auth,
        equipment,
        matches,
        reports,
        scoring,
        sports,
        standings,
        tabulation,
        teams,
        venues,
    )

app = FastAPI(
    title="Sports Management System API",
    description="Modular FastAPI backend for multi-sport tournaments, scheduling, live scoring, standings, and inventory.",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for module in (
    auth,
    sports,
    athletes,
    teams,
    venues,
    matches,
    scoring,
    standings,
    tabulation,
    equipment,
    announcements,
    reports,
):
    app.include_router(module.router)

__all__ = [
    "app",
    "AuthUser",
    "get_db",
    "get_optional_user",
    "get_current_user",
    "require_roles",
]
