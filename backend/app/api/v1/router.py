from fastapi import APIRouter

from app.api.v1 import auth, chat, health, images, models, upload_pdf, workspace

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(models.router)
api_router.include_router(chat.router)
api_router.include_router(upload_pdf.router)
api_router.include_router(workspace.router)
api_router.include_router(images.router, prefix="/images")
