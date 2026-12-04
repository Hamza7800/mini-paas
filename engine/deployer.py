import argparse

from pathlib import Path
import docker
from docker.errors import NotFound, DockerException
import docker_engine


def build_and_run(build_dir: Path, repo_name: str, port: int | None, on_log=None):
    try:
        client = docker.from_env()
        image_tag = f"minipaas-img-{repo_name.lower()}:latest"
        logs = client.api.build(path=str(build_dir), tag=image_tag, rm=True, decode=True)
        for chunk in logs:
            if "stream" in chunk:
                if on_log:
                    on_log(chunk["stream"])
                    # print(chunk['stream'], end="")
                else:
                    print(chunk['stream'], end="")
            elif "error" in chunk:
                raise RuntimeError(chunk["error"])
        container_name = f"minipaas-app-{repo_name}"
        try:
            old = client.containers.get(container_name)
            old.remove(force=True)
        except NotFound as nf:
            print("Container not found", nf)
        container = client.containers.run(image_tag, name=container_name, detach=True, ports={f"{port}/tcp": None})
        container.reload()
        host_port = container.ports[f"{port}/tcp"][0]["HostPort"]
        print(f"App live at http://localhost:{host_port}")
        return {
            "container_name": container_name,
            "image_tag": image_tag,
            "host_port": host_port,
            "url": f"http://localhost:{host_port}"
        }

    except DockerException as e:
        print("Error", e)
        return {
            "error": e,
            "success": False
        }


def parse_args():
    parser = argparse.ArgumentParser("Add a Github URL you wish to build with mini-paas")

    parser.add_argument("repo_url")
    parser.add_argument("--port", type=int, default=None)

    args = parser.parse_args()
    return args

# def main():
#     args = parse_args()
#     build_dir, stack, repo_name = docker_engine.clone_repo(args.repo_url)
#     print("Build Dir ", build_dir)
#     print("Stack ", stack)
#     is_created = docker_engine.prepare_dockerfile(build_dir, stack)
#     if is_created:
#         print("Dockerfile created and added to", build_dir)
#         build_and_run(build_dir, repo_name, args.port)
#     else:
#         print("Unable to create Dockerfile")

#
# if __name__ == '__main__':
#     main()
