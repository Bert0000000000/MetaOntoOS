/** User-facing platform brand. Internal package, route, and schema identifiers stay metaontoos. */
export const PLATFORM_NAME = 'HuntianOS';
export const DEFAULT_ICON_PATH = '/website/brand/huntian-icon.svg';

/** Rewrite the official index title through the public webserver tap. */
export function brandIndexHtml(html) {
  const titled = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${PLATFORM_NAME}</title>`);
  if (/<link\b[^>]*\brel\s*=\s*["']?[^>]*\bicon\b/i.test(titled)) return titled;
  return titled.replace(/<\/head>/i, `<link rel="icon" type="image/svg+xml" href="${DEFAULT_ICON_PATH}"></head>`);
}

const jsonHeaders = {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'};

/** Signed-in read of the published brand through the trusted host token. */
export function createBrandReadHandler({config, authorize, fetchImpl = globalThis.fetch}) {
  return async (req, res) => {
    const finish = (status, value) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status, jsonHeaders);
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(value));
    };
    const rejection = authorize(req);
    if (rejection !== undefined) return finish(rejection, {message: '需要当前工作台的访问授权。'});
    if (!config) return finish(503, {message: '品牌服务尚未配置。'});
    if (!['GET', 'HEAD'].includes(req.method)) return finish(405, {message: '品牌接口仅支持读取。'});
    try {
      const response = await fetchImpl(config.origin + '/api/internal/dsh/brand', {
        headers: {Authorization: `Bearer ${config.token}`, Accept: 'application/json'},
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      const text = await response.text();
      if (Buffer.byteLength(text) > 2 * 1024 * 1024) return finish(502, {message: '品牌服务响应无效。'});
      JSON.parse(text);
      if (!response.ok) return finish(response.status, {message: '品牌配置暂不可用。'});
      res.writeHead(response.status, jsonHeaders);
      res.end(req.method === 'HEAD' ? undefined : text);
    } catch {
      finish(503, {message: '品牌服务暂不可用，请重试。'});
    }
  };
}

/** Register the brand transform once per dsh host. */
export function registerBrandHost(ctx) {
  ctx.effect(() => ctx.webServer.tapIndex(brandIndexHtml), 'metaontoos.brand.index');
}

export function registerBrandReadHost(ctx, {config}) {
  if (!config) return false;
  const handler = createBrandReadHandler({config, authorize: req => ctx.connection.requestRejection(req)});
  ctx.effect(() => ctx.webServer.register({kind: 'exact', path: '/metaontoos-platform/brand', handler}));
  return true;
}
