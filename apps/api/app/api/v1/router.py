from fastapi import APIRouter

from app.api.v1.academics import router as academics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.profile import router as profile_router

api_v1_router = APIRouter()
api_v1_router.include_router(auth_router)
api_v1_router.include_router(profile_router)
api_v1_router.include_router(academics_router)
