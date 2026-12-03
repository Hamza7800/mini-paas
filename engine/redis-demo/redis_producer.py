import uuid

import redis
import json

r = redis.Redis(host="localhost", port=6379, decode_responses=True)

job = {
    "job_id": str(uuid.uuid4()),
    "type": "deploy",
    "project_id": "project_345",
    "repository": "https://github.com/user/project",
    "branch": "main",
    "attempts": 0,
}

job_data = json.dumps(job)

# queueName = "deployment_queue"
# r.lpush(queueName, job_data)
# r.rpush("deployment:pending", "job_101")
r.rpush("deployment:pending", job_data)

print("JOB Submitted", job["job_id"])
