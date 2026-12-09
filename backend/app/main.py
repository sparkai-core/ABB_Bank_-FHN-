"""FHN Smeta Yoxlama FastAPI entrypoint."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from app import supa
from app.config import get_settings
from app.routers import analytics, auth_users, estimates, reference, reports

settings = get_settings()
limiter = Limiter(key_func=get_remote_address, default_limits=[settings.rate_limit])


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await supa.aclose()


app = FastAPI(title="FHN Smeta Yoxlama API", version="1.0.0", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins or ["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return response


@app.exception_handler(Exception)
async def unhandled(_: Request, __: Exception):
    return JSONResponse(status_code=500, content={"detail": "Unexpected server error"})


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "openai": bool(settings.openai_api_key),
        "supabase": bool(settings.supabase_url and settings.supabase_service_key),
    }


@app.get("/")
async def root():
    return {"service": "fhn-smeta-api", "docs": "/docs"}


app.include_router(auth_users.router)
app.include_router(estimates.router)
app.include_router(reports.router)
app.include_router(reference.router)
app.include_router(analytics.router)
