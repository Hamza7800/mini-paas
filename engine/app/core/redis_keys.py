def deployment_events_key(deployment_id: str) -> str:
    return f"minipaas:events:{deployment_id}"
