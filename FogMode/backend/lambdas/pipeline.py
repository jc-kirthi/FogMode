"""Pipeline wiring connecting EventBridge risk.changed bus events to Notifier."""

from __future__ import annotations

from backend.adapters.contracts import DhundhRuntime

from .notifier import handle_notifier


def wire_runtime_handlers(runtime: DhundhRuntime) -> DhundhRuntime:
    """Attach local EventBridge handlers so risk.changed triggers Notifier automatically."""
    runtime.register_event_handler(
        "risk.changed", lambda env: handle_notifier(runtime, env)
    )
    return runtime
