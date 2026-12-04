import json

import redis

import docker_engine
from deployer import build_and_run

r = redis.Redis(
    host="localhost",
    port=6379,
    decode_responses=True,
    socket_keepalive=True,
    socket_timeout=10,
)

print("Worker Started")
# NEED TO FIX LOST OF BUGS SPECIALLY WITH KEYS
# ALSO lets come back to logs later
while True:
    result = r.brpop(
        "minipaas:build_queue",
        timeout=5,
    )
    if result is None:
        continue
    queue_name, raw_job = result
    job = json.loads(raw_job)
    print(job)
    deployment_id = job["id"]

    try:
        r.hset(f"minipaas:deploy:{deployment_id}", mapping={"status": "cloning"})

        build_dir, stack, repo_name = docker_engine.clone_repo(job["repo_url"])

        r.hset(f"minipaas:deploy:{deployment_id}", mapping={"status": "building"})
        docker_engine.prepare_dockerfile(build_dir, stack)

        def push_log(line: str):
            print(line)
            # r.lpush(f"minipaas:logs:{deployment_id}", line)

        container = build_and_run(
            build_dir, f"{repo_name}-{deployment_id[:8]}", job["port"], push_log
        )

        r.hset(
            f"minipaas:deploy:{deployment_id}",
            mapping={"status": "running", "container": json.dumps(container)},
        )

    except Exception as error:
        r.hset(f"minipaas:deploy:{deployment_id}", mapping={"status": "failed"})
        # r.hset(f"minipaas:logs:{deployment_id}", mapping={"error": str(error)})
        print(error)
