FROM node:24-bookworm-slim@sha256:a5f4366e834695d5f363b920c104953a535d3a9864d1bdf74566a0ebe01daee5 AS dependencies
ARG METAONTOOS_DEBIAN_MIRROR=http://deb.debian.org/debian
RUN case "$METAONTOOS_DEBIAN_MIRROR" in http://deb.debian.org/debian|http://mirrors.cloud.tencent.com/debian) ;; *) exit 1 ;; esac \
    && sed -i "s|http://deb.debian.org/debian|$METAONTOOS_DEBIAN_MIRROR|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends ca-certificates bash git python3 make g++ bubblewrap && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/dsh
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM dependencies AS runtime
RUN npm install --global pnpm@10.17.1 --ignore-scripts --no-audit --no-fund && test "$(pnpm --version)" = "10.17.1" && npm cache clean --force
RUN node node_modules/@deepseek-ai/dsh-subprocess-local/scripts/ensure-spawn-helper.mjs && node -e "require('node-pty'); require('koffi')"
RUN mkdir -p /home/dsh/.dsh /home/dsh/.agents /workspace /run/dsh /opt/metaontoos && chown -R 1000:1000 /home/dsh /workspace /run/dsh
COPY runtime/ /opt/metaontoos/
RUN ln -s /opt/dsh/node_modules /opt/metaontoos/node_modules
ENV HOME=/home/dsh DSH_HOME=/home/dsh/.dsh DSH_AGENTS_HOME=/home/dsh/.agents NODE_ENV=production
USER 1000:1000
WORKDIR /workspace
EXPOSE 3080
ENTRYPOINT ["node", "/opt/metaontoos/entrypoint.mjs"]
