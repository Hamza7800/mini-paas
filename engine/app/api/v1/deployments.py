import json

from fastapi import APIRouter, HTTPException, status
from app.core.redis import redis_client

router = APIRouter()


# @router.post("/deploy", status_code=status.HTTP_202_ACCEPTED)
# def deploy_app(deploy: DeployRequest):
#     try:
#         deployment_job: dict = {
#             "id": str(deploy.id),
#             "repo_url": str(deploy.repo_url),
#             "port": str(deploy.port or 3000),
#             "status": str(deploy.status),
#         }
#         deployment_job_data = json.dumps(deployment_job)
#         redis_client.hset(f"minipaas:deploy:{deployment_job['id']}", mapping=deployment_job)
#         redis_client.lpush("minipaas:build_queue", deployment_job_data)
#
#         # r.lpush("minipaas:build_queue",deployment_job_data)
#         # build_dir, stack, repo_name = docker_engine.clone_repo(deploy.repo_url)
#         # docker_engine.prepare_dockerfile(build_dir, stack)
#         # container = build_and_run(build_dir, repo_name, deploy.port)
#         # return container
#         return deployment_job_data
#
#     except (InvalidRepoURLError, GitCloneError, UnsupportedStackError) as client_err:
#         raise HTTPException(
#             status_code=status.HTTP_400_BAD_REQUEST,
#             detail=str(client_err),
#         )
#     except (
#             DockerfileGenerationError,
#             errors.BuildError,
#             errors.APIError,
#     ) as server_err:
#         raise HTTPException(
#             status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
#             detail=str(server_err),
#         )

@router.get("/deployments/{deployment_id}")
def get_deployments_update(deployment_id: str):
    data = redis_client.hgetall(f"minipaas:deploy:{deployment_id}")
    if not data:
        raise HTTPException(status_code=404, detail="Deployment not found")
    if data.get("container"):
        data["container"] = json.loads(data["container"])
    return data
