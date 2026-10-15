/** Host-only package boundary keeps the adapter out of the browser client graph. */
export const accountWebserverEntry = new URL('../host/account-webserver/index.mjs', import.meta.url).href;

/** Compose the guarded WebServer through official disable/insert patch semantics. */
export function accountWebserverPatch(adapterFileUrl) {
  let adapter;
  try {
    if (typeof adapterFileUrl !== 'string' && !(adapterFileUrl instanceof URL)) throw new TypeError();
    adapter = new URL(adapterFileUrl);
    if (adapter.protocol !== 'file:' || adapter.search || adapter.hash) throw new TypeError();
  } catch {
    throw new TypeError('Account webserver adapter must be a file URL without a query or fragment.');
  }
  return `- id: webserver
  disabled: true
- insert:
    - id: metaontoos-account-webserver
      name: ${JSON.stringify(adapter.href)}
      inject: [webStartup]
      config:
        host: !!js ctx.webStartup.host ?? '127.0.0.1'
        port: !!js ctx.webStartup.port ?? 3080
        tls: !!js ctx.webStartup.tls
        compression: gzip
        compressionLevel: 1
        compressionThresholdBytes: 1024
`;
}
