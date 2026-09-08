param()
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$probe = Join-Path $projectRoot 'mate-platform-backend/tests/compatibility/seaweedfs_live_probe.py'
# Pull an exact candidate Digest, never a moving tag. This is not Gate admission.
& docker pull 'chrislusf/seaweedfs@sha256:fc9f76fa993ad69966ffeb2f65d0318fcae39c6f8e20cf68ef7b3a5cb97769e5'
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
# Explicit probe: isolated dependencies, no project resolution or lockfile writes.
& uv run --isolated --no-project --python 3.12 --with 'pytest==8.4.2' --with 'httpx==0.28.1' --with 'botocore==1.40.18' python -m pytest $probe -q -rA --tb=short
exit $LASTEXITCODE
