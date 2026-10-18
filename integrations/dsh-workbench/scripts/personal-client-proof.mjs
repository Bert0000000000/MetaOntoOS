import assert from 'node:assert/strict';
import {request} from 'node:http';

function get(instance, path) {
  return new Promise((resolve, reject) => {
    // A validated pathname may start with //; keep it as the request path,
    // never reparse it as a URL that could select another credential recipient.
    const req = request(instance.origin, {
      path, method: 'GET', headers: {Host: instance.authority, Cookie: instance.cookie},
    }, res => {
      const chunks = [];
      let bytes = 0;
      res.on('error', reject);
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 32 * 1024 * 1024) res.destroy(new Error('Native client resource exceeds the smoke proof limit'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve({status: res.statusCode, contentType: res.headers['content-type'] ?? '', body: Buffer.concat(chunks)}));
    });
    req.setTimeout(10000, () => req.destroy(new Error('Native client resource timed out')));
    req.on('error', reject);
    req.end();
  });
}

/** Fetch the real authenticated HTML and its directly enumerated JS resources.
 * This deliberately does not execute browser JavaScript or claim UI acceptance.
 * A public authority is carried to the native bridge; cookies never leave it.
 */
export async function verifyPersonalClientResources(instance) {
  const html = await get(instance, '/');
  assert.equal(html.status, 200, 'native HTML HTTP status');
  assert.match(html.contentType, /^text\/html\b/i, 'native HTML content type');
  const text = html.body.toString('utf8');
  assert.ok(text.includes('__DSH_BOOT__'), 'Authenticated HTML must include the official client boot graph');
  const publicOrigin = new URL(`http://${instance.authority}`);
  const paths = new Set();
  let externalResourceCount = 0;
  for (const [tag] of text.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const attributes = Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map(([, name, double, single]) => [name.toLowerCase(), (double ?? single).replace(/&amp;/g, '&')]));
    const rel = attributes.rel?.toLowerCase().split(/\s+/) ?? [];
    const src = /^<script\b/i.test(tag) ? attributes.src
      : rel.includes('modulepreload') || rel.includes('preload') && attributes.as === 'script' ? attributes.href : undefined;
    if (!src) continue;
    const url = new URL(src, publicOrigin);
    if (url.origin !== publicOrigin.origin || url.username || url.password) {externalResourceCount++; continue;}
    paths.add(url.pathname + url.search);
  }
  assert.ok(paths.size > 0, 'Native HTML must enumerate its JavaScript resources');
  const resources = [];
  for (const path of paths) {
    const resource = await get(instance, path);
    assert.equal(resource.status, 200, `client resource HTTP status: ${path}`);
    assert.match(resource.contentType, /^(?:text|application)\/javascript\b/i, `JavaScript content type: ${path}`);
    assert.ok(resource.body.length > 0, `Empty JavaScript resource: ${path}`);
    resources.push({path, status: resource.status, bytes: resource.body.length});
  }
  return {htmlBytes: html.body.length, resources, externalResourceCount};
}
