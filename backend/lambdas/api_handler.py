"""Lambda: API Gateway entrypoint wrapping the FastAPI application."""

from __future__ import annotations

from typing import Any


def lambda_handler(event: dict[str, Any], context: Any = None) -> dict[str, Any]:
    """AWS Lambda entrypoint for API Gateway using Mangum when deployed on AWS."""
    try:
        from mangum import Mangum  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "Install 'mangum' in the AWS API Lambda bundle to serve FastAPI on API Gateway."
        ) from exc

    from backend.api.app import create_app

    asgi_handler = Mangum(create_app())
    return asgi_handler(event, context)
