from fastapi import APIRouter
from app.api.v1 import auth, chat, health, images, models, workspace

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router, prefix="/auth")
api_router.include_router(models.router, prefix="/models")
api_router.include_router(chat.router, prefix="/chat")
api_router.include_router(workspace.router, prefix="/workspace")
api_router.include_router(images.router, prefix="/images")
