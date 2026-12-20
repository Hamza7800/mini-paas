def deployment_events_key(deployment_id: str) -> str:
    return f"minipaas:events:{deployment_id}"


def deployment_build_logs_key(deployment_id: str) -> str:
    return f"minipaas:build_logs:{deployment_id}"


def build_health_check_key() -> str:
    return "minipaas:build_health_check"


def build_queue_key() -> str:
    return "minipaas:build_queue"
