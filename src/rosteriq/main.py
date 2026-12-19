from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from rosteriq.config import settings
from rosteriq.database import db, DatabaseError


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    db.close()


app = FastAPI(
    title="RosterIQ API",
    description=(
        "Intelligent Workforce Scheduling System"
    ),
    version="1.0.0",
    lifespan=lifespan
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)


@app.get("/")
def root():
    return {
        "application": "RosterIQ",
        "version": "1.0.0",
        "status": "running"
    }


@app.get("/health")
def health():

    try:
        db.health_check()

        return {
            "status": "healthy",
            "database": "connected",
            "provider": "Supabase PostgreSQL",
            "connection_method": "REST API"
        }

    except DatabaseError:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed"
        )

from rosteriq.routes.rosters import router as roster_router

app.include_router(roster_router)

from rosteriq.routes.management import router as management_router
app.include_router(management_router)
