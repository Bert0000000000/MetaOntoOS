"""Require the current main commit and its latest successful, same-repository CI run."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import urllib.parse
import urllib.request

SHA = re.compile(r"[0-9a-f]{40}\Z")


def same_source(run, revision, repository):
    return (run.get("name") == "CI" and run.get("head_sha") == revision
            and run.get("head_branch") == "main" and run.get("event") == "push"
            and (run.get("head_repository") or {}).get("full_name") == repository)


def validate(event, event_name, repository, main_sha, checkout_sha, runs):
    if not SHA.fullmatch(main_sha) or checkout_sha != main_sha:
        raise ValueError("Checkout is not the current full main revision")
    if (event.get("repository") or {}).get("full_name") != repository:
        raise ValueError("Unexpected event repository")
    if event_name == "workflow_run":
        trigger = event.get("workflow_run") or {}
        if (not same_source(trigger, main_sha, repository)
                or trigger.get("status") != "completed" or trigger.get("conclusion") != "success"):
            raise ValueError("Only a successful same-repository main push CI may deploy")
    elif event_name == "workflow_dispatch":
        if event.get("ref") != "refs/heads/main":
            raise ValueError("Manual deployment must be dispatched from main")
    else:
        raise ValueError("Unsupported deployment event")
    candidates = [run for run in runs if same_source(run, main_sha, repository)]
    if not candidates:
        raise ValueError("No exact-revision main push CI run exists")
    latest = max(candidates, key=lambda run: (int(run.get("run_number", 0)),
                                             int(run.get("id", 0)), int(run.get("run_attempt", 0))))
    if latest.get("status") != "completed" or latest.get("conclusion") != "success":
        raise ValueError("The latest exact-revision CI run has not succeeded")
    return main_sha


def api(path):
    request = urllib.request.Request("https://api.github.com/" + path, headers={
        "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        "Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
        "User-Agent": "MetaOntoOS-Tencent-release-gate",
    })
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--operation", choices=("deploy", "rollback"), default="deploy")
    args = parser.parse_args()
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    repository = os.environ["GITHUB_REPOSITORY"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Invalid repository")
    main_sha = api(f"repos/{repository}/git/ref/heads/main")["object"]["sha"]
    checkout_sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if args.operation == "rollback":
        if (os.environ["GITHUB_EVENT_NAME"] != "workflow_dispatch"
                or event.get("ref") != "refs/heads/main" or checkout_sha != main_sha
                or not SHA.fullmatch(main_sha)
                or (event.get("repository") or {}).get("full_name") != repository):
            raise ValueError("Rollback requires an explicit main dispatch from this repository")
        revision = main_sha
    else:
        runs = []
        for page in range(1, 11):
            query = urllib.parse.urlencode(dict(branch="main", event="push", head_sha=main_sha,
                                               per_page=100, page=page))
            batch = api(f"repos/{repository}/actions/workflows/ci.yml/runs?{query}")["workflow_runs"]
            runs.extend(batch)
            if len(batch) < 100:
                break
        else:
            raise ValueError("Too many exact-revision CI runs; cannot establish latest run")
        revision = validate(event, os.environ["GITHUB_EVENT_NAME"], repository,
                            main_sha, checkout_sha, runs)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write("sha=" + revision + "\n")
    print("Release gate accepted current main " + revision + " for " + args.operation)


if __name__ == "__main__":
    main()
