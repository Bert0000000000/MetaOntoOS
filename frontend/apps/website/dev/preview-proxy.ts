/** Preserve untrusted origins; never turn another local port into a same-origin login. */
export function previewOrigin(headers: { host?: string; origin?: string | string[] }): string | undefined {
  const origin = typeof headers.origin === 'string' ? headers.origin : undefined;
  const ownOrigin = `http://${headers.host}`;
  if (['http://127.0.0.1:5174', 'http://localhost:5174'].includes(ownOrigin) && origin === ownOrigin) return 'http://127.0.0.1:3101';
  return origin;
}
