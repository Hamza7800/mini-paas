from datetime import datetime, timezone
import logging
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.crypto import decrypt_env_value, encrypt_env_value
from app.db.session import SessionLocal
from app.models.deployments import Deployment, DeploymentStatus
from app.models.env_var import EnvVar
from app.models.project import Project
from app.schemas.env_var import EnvVarInput, EnvVarUpdateRequest

logger = logging.getLogger(__name__)

LIVE_STATUSES = {DeploymentStatus.RUNNING, DeploymentStatus.ACTIVE}
MASK_PLACEHOLDER = "••••••••••••"


def _require_owned_project(
    project_id: uuid.UUID, user_id: str, db: Session
) -> Project:
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    if project.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this project",
        )
    return project


def _serialize_env_row(row: EnvVar, project_id_str: str) -> dict:
    if row.is_secret:
        display_val = MASK_PLACEHOLDER
    else:
        try:
            display_val = decrypt_env_value(row.value, project_id_str, row.key)
        except Exception:
            display_val = MASK_PLACEHOLDER

    return {
        "id": str(row.id),
        "projectId": project_id_str,
        "key": row.key,
        "maskedValue": display_val,
        "isSecret": bool(row.is_secret),
        "createdAt": row.created_at,
        "updatedAt": row.updated_at,
    }


def compute_project_redeploy_state(
    project: Project, db: Session
) -> tuple[bool, bool]:
    """Returns (needs_redeploy, has_deployments)."""
    deps = list(
        db.scalars(
            select(Deployment)
            .where(Deployment.project_id == project.id)
            .order_by(Deployment.created_at.desc())
        ).all()
    )
    has_deployments = len(deps) > 0
    if not has_deployments or not project.env_updated_at:
        return False, has_deployments

    active_dep: Deployment | None = None
    if project.active_deployment_id:
        for d in deps:
            if str(d.id) == project.active_deployment_id and d.status in LIVE_STATUSES:
                active_dep = d
                break
    if active_dep is None:
        active_dep = next((d for d in deps if d.status in LIVE_STATUSES), None)

    # Compare against the currently active deployment (or latest deployment if stopped)
    baseline_dep = active_dep or deps[0]
    needs_redeploy = bool(
        baseline_dep and project.env_updated_at > baseline_dep.created_at
    )
    return needs_redeploy, has_deployments


def list_project_env_vars(
    project_id: uuid.UUID, user_id: str, db: Session
) -> dict:
    project = _require_owned_project(project_id, user_id, db)
    rows = list(
        db.scalars(
            select(EnvVar)
            .where(EnvVar.project_id == project.id)
            .order_by(EnvVar.key.asc())
        ).all()
    )
    project_id_str = str(project.id)
    needs_redeploy, has_deployments = compute_project_redeploy_state(project, db)
    return {
        "items": [_serialize_env_row(r, project_id_str) for r in rows],
        "needsRedeploy": needs_redeploy,
        "hasDeployments": has_deployments,
    }


def upsert_project_env_vars(
    project_id: uuid.UUID,
    user_id: str,
    inputs: list[EnvVarInput],
    db: Session,
) -> dict:
    project = _require_owned_project(project_id, user_id, db)
    project_id_str = str(project.id)
    now = datetime.now(timezone.utc)

    existing_rows = {
        row.key: row
        for row in db.scalars(
            select(EnvVar).where(EnvVar.project_id == project.id)
        ).all()
    }

    # Deduplicate incoming keys (last occurrence wins, matching .env file semantics)
    deduped: dict[str, EnvVarInput] = {}
    for item in inputs:
        deduped[item.key] = item

    touched_rows: list[EnvVar] = []
    for key, item in deduped.items():
        encrypted = encrypt_env_value(item.value, project_id_str, key)
        if key in existing_rows:
            row = existing_rows[key]
            row.value = encrypted
            row.is_secret = item.isSecret
            row.updated_at = now
            touched_rows.append(row)
        else:
            row = EnvVar(
                project_id=project.id,
                key=key,
                value=encrypted,
                is_secret=item.isSecret,
                created_at=now,
                updated_at=now,
            )
            db.add(row)
            touched_rows.append(row)

    project.env_updated_at = now
    project.updated_at = now
    db.commit()

    all_rows = list(
        db.scalars(
            select(EnvVar)
            .where(EnvVar.project_id == project.id)
            .order_by(EnvVar.key.asc())
        ).all()
    )
    needs_redeploy, has_deployments = compute_project_redeploy_state(project, db)
    return {
        "items": [_serialize_env_row(r, project_id_str) for r in all_rows],
        "needsRedeploy": needs_redeploy,
        "hasDeployments": has_deployments,
    }


def update_project_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    user_id: str,
    payload: EnvVarUpdateRequest,
    db: Session,
) -> dict:
    project = _require_owned_project(project_id, user_id, db)
    project_id_str = str(project.id)

    row = db.get(EnvVar, env_id)
    if not row or row.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Environment variable not found",
        )

    old_key = row.key
    new_key = payload.key if payload.key is not None else old_key

    if new_key != old_key:
        duplicate = db.scalar(
            select(EnvVar).where(
                EnvVar.project_id == project.id,
                EnvVar.key == new_key,
                EnvVar.id != row.id,
            )
        )
        if duplicate:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Environment variable '{new_key}' already exists on this project",
            )

    if payload.value is not None:
        plaintext = payload.value
    else:
        plaintext = decrypt_env_value(row.value, project_id_str, old_key)

    now = datetime.now(timezone.utc)
    row.key = new_key
    row.value = encrypt_env_value(plaintext, project_id_str, new_key)
    if payload.isSecret is not None:
        row.is_secret = payload.isSecret
    row.updated_at = now

    project.env_updated_at = now
    project.updated_at = now
    db.commit()

    all_rows = list(
        db.scalars(
            select(EnvVar)
            .where(EnvVar.project_id == project.id)
            .order_by(EnvVar.key.asc())
        ).all()
    )
    needs_redeploy, has_deployments = compute_project_redeploy_state(project, db)
    return {
        "items": [_serialize_env_row(r, project_id_str) for r in all_rows],
        "needsRedeploy": needs_redeploy,
        "hasDeployments": has_deployments,
    }


def delete_project_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    user_id: str,
    db: Session,
) -> dict:
    project = _require_owned_project(project_id, user_id, db)
    row = db.get(EnvVar, env_id)
    if not row or row.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Environment variable not found",
        )

    deleted_id = str(row.id)
    db.delete(row)

    now = datetime.now(timezone.utc)
    project.env_updated_at = now
    project.updated_at = now
    db.commit()

    needs_redeploy, has_deployments = compute_project_redeploy_state(project, db)
    return {
        "id": deleted_id,
        "needsRedeploy": needs_redeploy,
        "hasDeployments": has_deployments,
    }


def reveal_project_env_var(
    project_id: uuid.UUID,
    env_id: uuid.UUID,
    user_id: str,
    db: Session,
) -> dict:
    project = _require_owned_project(project_id, user_id, db)
    row = db.get(EnvVar, env_id)
    if not row or row.project_id != project.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Environment variable not found",
        )

    plaintext = decrypt_env_value(row.value, str(project.id), row.key)
    return {
        "id": str(row.id),
        "key": row.key,
        "value": plaintext,
    }


def get_decrypted_project_env_dict(project_id: str) -> dict[str, str]:
    """Internal worker helper: decrypts project env vars in memory for containers.run(environment=...)."""
    proj_uuid = uuid.UUID(str(project_id))
    project_id_str = str(proj_uuid)
    env_map: dict[str, str] = {}

    with SessionLocal() as db:
        rows = db.scalars(
            select(EnvVar)
            .where(EnvVar.project_id == proj_uuid)
            .order_by(EnvVar.key.asc())
        ).all()
        for row in rows:
            try:
                env_map[row.key] = decrypt_env_value(
                    row.value, project_id_str, row.key
                )
            except Exception as err:
                logger.error(
                    "Failed decrypting env var '%s' for project %s: %s",
                    row.key,
                    project_id_str,
                    err,
                )
    return env_map
