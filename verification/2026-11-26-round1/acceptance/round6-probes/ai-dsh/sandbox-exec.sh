id
echo "---readonly-rootfs---"
( echo probe > /etc/sandbox-probe ) 2>&1 || echo "ETC_WRITE_DENIED"
echo "---workspace---"
[ -w /workspace ] && echo "WORKSPACE_WRITABLE=yes" || echo "WORKSPACE_WRITABLE=no"
echo "---docker-sock---"
[ -S /var/run/docker.sock ] && echo "DOCKER_SOCK=present" || echo "DOCKER_SOCK=absent"
echo "---proc-status---"
grep -E '^(CapEff|NoNewPrivs|Seccomp):' /proc/self/status
echo "---listener---"
grep -E ':0C08 00000000:0000 0A' /proc/net/tcp || true