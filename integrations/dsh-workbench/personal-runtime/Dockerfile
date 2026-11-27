FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS dependencies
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
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "const os=require('node:os'),net=require('node:net');const address=Object.values(os.networkInterfaces()).flat().find(item=>item&&item.family==='IPv4'&&!item.internal)?.address;if(!address)process.exit(1);const socket=net.connect(3080,address);socket.setTimeout(3000);socket.on('connect',()=>{socket.end();process.exit(0)});socket.on('timeout',()=>process.exit(1));socket.on('error',()=>process.exit(1))"
ENTRYPOINT ["node", "/opt/metaontoos/entrypoint.mjs"]
