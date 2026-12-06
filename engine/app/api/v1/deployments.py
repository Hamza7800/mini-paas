import json

from fastapi import APIRouter, HTTPException, status, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.core.redis import redis_client
from app.models import Deployment

router = APIRouter()


@router.get("/deployments/{deployment_id}")
def deployments_details(deployment_id: str, db: Session = Depends(get_db())):
    deployment = db.get(Deployment, deployment_id)
    if not deployment:
        raise HTTPException(
            status_code=404,
            detail="Deployment not found"
        )

    return deployment
    # data = redis_client.hgetall(f"minipaas:deploy:{deployment_id}")
    # if not data:
    #     raise HTTPException(status_code=404, detail="Deployment not found")
    # if data.get("container"):
    #     data["container"] = json.loads(data["container"])
    # return data
