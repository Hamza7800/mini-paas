from fastapi import APIRouter
from app.api.v1 import deployments, containers, projects

api_router = APIRouter(prefix="/api/v1")

api_router.include_router(deployments.router, prefix="/deployments", tags=["Deployments"])
api_router.include_router(containers.router, prefix="/containers", tags=["Containers"])
api_router.include_router(projects.router, prefix="/projects", tags=["Containers"])
