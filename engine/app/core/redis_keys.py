def deployment_events_key(deployment_id: str) -> str:
    return f"minipaas:events:{deployment_id}"


def build_health_check_key() -> str:
    return f"minipaas:build_health_check"


def build_queue_key() -> str:
    return f"minipaas:build_queue"
