import argparse
import subprocess
import shutil
import os
import stat
from pathlib import Path


def handle_remove_error(func, path, exc):
    os.chmod(path, stat.S_IWRITE)
    func(path)


def main():
    parser = argparse.ArgumentParser("Add a Github URL you wish to build with mini-pass")

    parser.add_argument("repo_url")
    parser.add_argument("--port", type=int, default=None)

    args = parser.parse_args()
    repo_url = args.repo_url
    if not repo_url.startswith("https://") or not repo_url.endswith(".git"):
        print("INVALID URL")
    else:
        repo_name = repo_url.split("/")[-1].replace(".git", "").lower()
        print("Repo URL :->", repo_url)
        print("Repo Name:->", repo_name)

        folder = Path(f"builds/{repo_name}")
        if folder.exists():
            print(f"Folder {repo_name} already exists")
            shutil.rmtree(folder, onexc=handle_remove_error)
            if not folder.exists():
                print("Folder successfully deleted")
            else:
                print("Failed to delete folder")
        # folder.mkdir(parents=True, exist_ok=True)
        # print("Folder recreated")

        build_dir = folder.resolve()
        try:
            process = subprocess.Popen(
                ["git", "clone", "--depth", "1", repo_url, str(build_dir)],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1
            )
            for line in process.stdout:
                print(line, end="")
            return_code = process.wait()
            if return_code != 0:
                print(f"Process failed with exit code {return_code}")

        except subprocess.CalledProcessError as e:
            print(e)
        except subprocess.TimeoutExpired:
            print("Command Timeout")


if __name__ == '__main__':
    main()
