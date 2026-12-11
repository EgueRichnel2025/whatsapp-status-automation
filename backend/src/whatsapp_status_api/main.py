from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from uuid import UUID, uuid4

from fastapi import FastAPI, Request, Response, status
from fastapi.responses import JSONResponse
from psycopg_pool import ConnectionPool
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from whatsapp_status_api.auth import JWTVerifier
from whatsapp_status_api.database import database_is_ready
from whatsapp_status_api.dependencies import APIError
from whatsapp_status_api.routes import router as product_router
from whatsapp_status_api.settings import Settings


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self,
        request: Request,
        call_next: RequestResponseEndpoint,
    ) -> Response:
        supplied_id = request.headers.get("X-Correlation-ID")
        try:
            correlation_id = str(UUID(supplied_id)) if supplied_id else str(uuid4())
        except ValueError, TypeError, AttributeError:
            correlation_id = str(uuid4())

        request.state.correlation_id = correlation_id
        response = await call_next(request)
        response.headers["X-Correlation-ID"] = correlation_id
        return response


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        pool: ConnectionPool | None = None
        if config.database_url:
            pool = ConnectionPool(
                conninfo=config.database_url,
                min_size=config.db_pool_min_size,
                max_size=config.db_pool_max_size,
                timeout=5.0,
                open=False,
                kwargs={"application_name": "whatsapp-status-api"},
            )
            pool.open(wait=False)

        app.state.db_pool = pool
        app.state.settings = config
        if config.auth_is_configured:
            app.state.jwt_verifier = JWTVerifier(
                issuer=config.auth_issuer or "",
                audience=config.auth_audience or "",
                jwks_url=config.auth_jwks_url or "",
                clock_skew_seconds=config.auth_clock_skew_seconds,
            )
        else:
            app.state.jwt_verifier = None

        try:
            yield
        finally:
            if pool is not None:
                pool.close()

    app = FastAPI(
        title="WhatsApp Status Automation API",
        version="0.2.0",
        description=(
            "Provider-neutral product API with OIDC bearer-token verification, "
            "tenant workspace management, text content and private media storage."
        ),
        lifespan=lifespan,
    )
    app.add_middleware(CorrelationIdMiddleware)

    @app.exception_handler(APIError)
    async def api_error_handler(request: Request, exc: APIError) -> JSONResponse:
        correlation_id = getattr(request.state, "correlation_id", str(uuid4()))
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                    "retryable": exc.retryable,
                    "correlation_id": correlation_id,
                }
            },
        )

    @app.get("/health/live", tags=["health"], summary="Liveness probe")
    def liveness() -> dict[str, str]:
        return {"status": "ok", "service": "whatsapp-status-api"}

    @app.get("/health/ready", tags=["health"], summary="Readiness probe")
    def readiness(request: Request, response: Response) -> dict[str, str]:
        pool = getattr(request.app.state, "db_pool", None)
        if not database_is_ready(pool):
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return {"status": "not_ready", "database": "unavailable"}
        return {"status": "ready", "database": "reachable"}

    app.include_router(product_router)
    return app


app = create_app()
