import uuid

import docker
from fastapi import APIRouter, Body, Depends, HTTPException, status
import redis
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_docker, get_redis
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.deployment import NewDeploy, NewDeployRequest
from app.schemas.project import (
    ProjectCreateRequest,
    ProjectData,
    ProjectDeleteResult,
    ProjectDeps,
    ProjectSchema,
)
from app.services import deployer

router = APIRouter()


@router.post(
    "", response_model=ApiResponse[ProjectData], status_code=status.HTTP_201_CREATED
)
def create_project(
    payload: ProjectCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    try:
        project_data = deployer.create_project_and_deploy(
            payload=payload,
            user_id=current_user.id,
            db=db,
            r=r,
        )
        return {
            "success": True,
            "message": "Project Created Successfully",
            "data": project_data,
        }
    except HTTPException:
        raise
    except Exception as err:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Unable to create project: {err}",
        )


@router.get("", response_model=ApiResponse[list[ProjectSchema]])
def list_projects(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects_data = deployer.list_projects(
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Projects fetched successfully",
        "data": projects_data,
    }


@router.get("/{project_id}/detail", response_model=ApiResponse[ProjectSchema])
def get_project_detail(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project_data = deployer.get_project_detail(
        project_id=project_id,
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Project fetched successfully",
        "data": project_data,
    }


@router.get("/{project_id}", response_model=ApiResponse[list[ProjectDeps]])
def list_project_deployments(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    dep_list = deployer.list_project_deployments(
        project_id=project_id,
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Deployments fetched successfully",
        "data": dep_list,
    }


@router.post("/{project_id}/new-deployment", response_model=ApiResponse[NewDeploy])
def project_new_deployment(
    project_id: uuid.UUID,
    payload: NewDeployRequest | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    deployment = deployer.create_deployment(
        project_id=project_id,
        user_id=current_user.id,
        db=db,
        r=r,
        repo_url_override=payload.repo_url if payload else None,
    )
    return {
        "success": True,
        "message": "New Deployment Queued",
        "data": {
            "id": str(deployment["id"]),
            "status": str(deployment["status"]),
        },
    }


@router.delete("/{project_id}", response_model=ApiResponse[ProjectDeleteResult])
def delete_project_route(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    docker_client: docker.DockerClient = Depends(get_docker),
    redis_client: redis.Redis = Depends(get_redis),
):
    result = deployer.delete_project(
        project_id=project_id,
        user_id=current_user.id,
        db=db,
        docker_client=docker_client,
        redis_client=redis_client,
    )
    return {
        "success": True,
        "message": "Project and all associated containers deleted",
        "data": result,
    }
