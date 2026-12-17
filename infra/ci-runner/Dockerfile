FROM ubuntu:24.04

ARG RUNNER_VERSION=2.339.1
ARG RUNNER_SHA256=54f810059f43463d2caf9d57fec2fc04fab8f57fd207c6d77be57ff7f07ba11f
ARG RUNNER_DOWNLOAD_URL=""

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TZ=Asia/Shanghai \
    HOME=/data/home

# The official Ubuntu archive is slow from this mainland host; its built-in
# Tencent Cloud mirror is reachable over the host network for job-time apt installs.
RUN sed -i -e 's|http://archive.ubuntu.com/ubuntu/|http://mirrors.tencentyun.com/ubuntu/|g' \
              -e 's|http://security.ubuntu.com/ubuntu/|http://mirrors.tencentyun.com/ubuntu/|g' \
              /etc/apt/sources.list.d/ubuntu.sources

# Base toolchain used by the three npm workspaces, Python tests and Playwright.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg git git-lfs jq tar gzip xz-utils unzip zip \
      rsync openssh-client build-essential pkg-config libpq-dev libatomic1 \
      python3 python3-venv python3-pip python3-dev \
      libffi-dev libssl-dev libxml2-dev libxslt1-dev \
      procps iproute2 iputils-ping dnsutils netcat-openbsd \
 && rm -rf /var/lib/apt/lists/*

# Inner Docker Engine. It belongs only to this container's network and cgroup
# namespace; the host Docker socket is deliberately never mounted.
RUN install -m 0755 -d /etc/apt/keyrings \
 && curl -fsSL --retry 8 --retry-all-errors --retry-delay 2 --connect-timeout 15 --max-time 60 \
      https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc \
 && chmod a+r /etc/apt/keyrings/docker.asc \
 && printf 'deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable\n' > /etc/apt/sources.list.d/docker.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin \
 && rm -rf /var/lib/apt/lists/*

# Disposable isolated runner: allow the workflow's --target pip installs on
# Ubuntu 24.04's PEP 668 managed Python.
RUN printf '[global]\nbreak-system-packages = true\n' > /etc/pip.conf

# Node 24 is the repository's CI runtime. Workflows also use setup-node,
# but keeping the base runtime in the image makes diagnostics and shell
# steps inside the disposable runner predictable.
RUN curl -fsSL --retry 8 --retry-all-errors --retry-delay 2 --connect-timeout 15 --max-time 60 \
      https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh \
 && bash /tmp/nodesource_setup.sh \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -f /tmp/nodesource_setup.sh \
 && rm -rf /var/lib/apt/lists/* \
 && node --version && npm --version

# Official GitHub Actions runner, pinned and checksum-verified.
RUN mkdir -p /opt/actions-runner \
 && RUNNER_URL="${RUNNER_DOWNLOAD_URL:-https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz}" \
 && curl --fail --silent --show-error --location --retry 8 --retry-all-errors --retry-delay 2 --connect-timeout 15 --max-time 180 \
      -o /tmp/actions-runner.tar.gz \
      "${RUNNER_URL}" \
 && echo "${RUNNER_SHA256}  /tmp/actions-runner.tar.gz" | sha256sum --check - \
 && tar -xzf /tmp/actions-runner.tar.gz -C /opt/actions-runner \
 && rm -f /tmp/actions-runner.tar.gz \
 && /opt/actions-runner/bin/installdependencies.sh \
 && rm -rf /var/lib/apt/lists/*

# actionlint is required by workflow-validation. Bake it into the runner image:
# downloading the release directly from github.com is often very slow here.
ARG ACTIONLINT_VERSION=1.7.12
ARG ACTIONLINT_SHA256=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8
ARG ACTIONLINT_DOWNLOAD_URL=""
RUN mkdir -p /tmp/actionlint \
 && ACTIONLINT_URL="${ACTIONLINT_DOWNLOAD_URL:-https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz}" \
 && curl --fail --silent --show-error --location --retry 8 --retry-all-errors --retry-delay 2 --connect-timeout 15 --max-time 180 \
      -o /tmp/actionlint.tar.gz "${ACTIONLINT_URL}" \
 && echo "${ACTIONLINT_SHA256}  /tmp/actionlint.tar.gz" | sha256sum --check - \
 && tar -xzf /tmp/actionlint.tar.gz -C /tmp/actionlint actionlint \
 && install -m 0755 /tmp/actionlint/actionlint /usr/local/bin/actionlint \
 && rm -rf /tmp/actionlint /tmp/actionlint.tar.gz \
 && /usr/local/bin/actionlint -version

COPY runner-entrypoint.sh /usr/local/bin/runner-entrypoint
COPY configure-runner.sh /usr/local/bin/configure-runner
RUN chmod 0755 /usr/local/bin/runner-entrypoint /usr/local/bin/configure-runner

# Prefer mainland-reachable package mirrors for toolchains that download at
# job time. Integrity is still pinned by requirements.txt, package-lock.json
# and Playwright's own manifest checksums. Keep these after the expensive
# install layers so changing mirrors never invalidates the base toolchain.
ENV PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    PIP_DEFAULT_TIMEOUT=60 \
    NPM_CONFIG_REGISTRY=https://registry.npmmirror.com \
    PLAYWRIGHT_DOWNLOAD_HOST=https://cdn.npmmirror.com/binaries/playwright

# This entire container is the disposable isolation boundary; the GitHub
# runner must still be allowed to start as its root user for unattended mode.
ENV RUNNER_ALLOW_RUNASROOT=1

ENTRYPOINT ["/usr/local/bin/runner-entrypoint"]
