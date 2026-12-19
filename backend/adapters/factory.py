"""Runtime factory selecting local emulator (default) or AWS boto3 runtime."""

from __future__ import annotations

import os
from pathlib import Path

from .aws_boto3 import AwsBoto3Runtime
from .contracts import DhundhRuntime
from .local_runtime import LocalDhundhRuntime


def create_runtime(db_path: str | Path | None = None) -> DhundhRuntime:
    """Create the configured runtime; defaults to local SQLite emulator with zero AWS setup."""
    mode = os.getenv("DHUNDH_BACKEND_MODE", "local").strip().lower()
    if mode == "aws":
        required = (
            "TRIPS_TABLE",
            "OBSERVATIONS_TABLE",
            "ALERT_STATE_TABLE",
            "NOTIFICATIONS_TABLE",
            "HISTORY_TABLE",
            "ASSESSMENT_HISTORY_TABLE",
            "EVENT_BUS_NAME",
        )
        missing = [name for name in required if not os.getenv(name)]
        if missing:
            raise RuntimeError(
                "AWS runtime configuration is incomplete; missing "
                + ", ".join(missing)
                + ". Refusing to fall back to local storage."
            )
        return AwsBoto3Runtime()
    resolved_db = db_path or os.getenv("DHUNDH_LOCAL_DB", "data/dhundh_local.db")
    return LocalDhundhRuntime(db_path=resolved_db)
