import uuid

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.env_var import (
    EnvVarBulkUpsertRequest,
    EnvVarDeleteData,
    EnvVarInput,
    EnvVarListData,
    EnvVarMutationData,
    EnvVarRevealData,
    EnvVarUpdateRequest,
)
from app.services import env_vars as env_service

router = APIRouter()


@router.get("", response_model=ApiResponse[EnvVarListData])
def list_env_vars(
    project_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.list_project_env_vars(
        project_id=project_id,
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Environment variables fetched successfully",
        "data": data,
    }


@router.post(
    "",
    response_model=ApiResponse[EnvVarMutationData],
    status_code=status.HTTP_201_CREATED,
)
def create_env_var(
    project_id: uuid.UUID,
    payload: EnvVarInput,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.upsert_project_env_vars(
        project_id=project_id,
        user_id=current_user.id,
        inputs=[payload],
        db=db,
    )
    return {
        "success": True,
        "message": f"Saved '{payload.key}'",
        "data": data,
    }


@router.post(
    "/bulk",
    response_model=ApiResponse[EnvVarMutationData],
    status_code=status.HTTP_201_CREATED,
)
def bulk_upsert_env_vars(
    project_id: uuid.UUID,
    payload: EnvVarBulkUpsertRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.upsert_project_env_vars(
        project_id=project_id,
        user_id=current_user.id,
        inputs=payload.items,
        db=db,
    )
    return {
        "success": True,
        "message": f"Saved {len(payload.items)} environment variable(s)",
        "data": data,
    }


@router.get("/{env_id}/reveal", response_model=ApiResponse[EnvVarRevealData])
def reveal_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.reveal_project_env_var(
        project_id=project_id,
        env_id=env_id,
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Variable decrypted",
        "data": data,
    }


@router.patch("/{env_id}", response_model=ApiResponse[EnvVarMutationData])
def update_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    payload: EnvVarUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.update_project_env_var(
        project_id=project_id,
        env_id=env_id,
        user_id=current_user.id,
        payload=payload,
        db=db,
    )
    return {
        "success": True,
        "message": "Environment variable updated",
        "data": data,
    }


@router.delete("/{env_id}", response_model=ApiResponse[EnvVarDeleteData])
def delete_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = env_service.delete_project_env_var(
        project_id=project_id,
        env_id=env_id,
        user_id=current_user.id,
        db=db,
    )
    return {
        "success": True,
        "message": "Environment variable deleted",
        "data": data,
    }
