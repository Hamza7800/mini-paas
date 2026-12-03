import redis
import json
import time

r = redis.Redis(host="localhost", port=6379, decode_responses=True)


def deploy_job(job):
    print(f"Starting Job {job["job_id"]}")
    time.sleep(5)
    print("Deployment Completed")


def acknowledge_job(raw_job):
    r.lrem("deployment:processing", 1, raw_job)


def worker():
    while True:
        print("WORKER started. Waiting for jobs....")

        raw_job = r.blmove(first_list="deployment:pending",
                           second_list="deployment:processing",
                           src="RIGHT",
                           dest="LEFT",
                           timeout=0
                           )

        job = json.loads(raw_job)
        print("Received:", job["job_id"])
        try:
            deploy_job(job)
            acknowledge_job(raw_job)
            print("JOB Acknowledged!")
        except Exception as error:
            print("Deployment failed:", error)
            # Do NOT acknowledge.
            # Job remains in processing for recovery.
            print("Job retained in processing queue.")

        # queueName = "deployment_queue"
        # result = r.brpop(queueName, timeout=0)
        # queue_name, job_data = result

        # job = json.loads(job_data)
        # print("Received job:", job)
        #
        # print(f"Deploying project:", job["project_id"])
        #
        # r.blmove("deployment:pending", "deployment:processing", 0)


if __name__ == "__main__":
    worker()
