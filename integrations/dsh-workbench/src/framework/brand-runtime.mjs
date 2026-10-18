export const DEFAULT_ICON_PATH = '/website/brand/huntian-icon.svg';
export const defaultBrand = Object.freeze({
  platformName: 'HuntianOS',
  headline: '探索未至之境',
  badge: '预览版',
  iconSvg: '',
  wordmarkSvg: '',
});

/** SVG is rendered through an image URL, so scripts inside the markup cannot execute. */
export function brandAssetUrl(svg) {
  return typeof svg === 'string' && svg.trim() ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}` : '';
}

export function brandIconHref(brand) {
  return brandAssetUrl(brand?.iconSvg) || DEFAULT_ICON_PATH;
}

export function brandWordmarkHref(brand) {
  return brandAssetUrl(brand?.wordmarkSvg);
}

export function brandFromSnapshot(snapshot) {
  const brand = snapshot?.state?.brand;
  return brand?.effective ?? brand?.draft ?? defaultBrand;
}

/** Authenticated host read; every signed-in user receives only the published brand. */
export async function fetchPublishedBrand(fetchImpl = globalThis.fetch, signal) {
  const response = await fetchImpl('/metaontoos-platform/brand', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {Accept: 'application/json'},
    signal,
  });
  if (!response.ok) throw new Error('品牌配置暂不可用。');
  const value = await response.json();
  if (!value?.brand || typeof value.brand.platformName !== 'string') throw new Error('品牌配置响应无效。');
  return value.brand;
}

/** Apply the published brand to the workbench document after authentication. */
export function applyBrandToDocument(brand, document = globalThis.document) {
  if (!document) return;
  const value = {...defaultBrand, ...(brand ?? {})};
  document.title = value.platformName;
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'icon');
    link.setAttribute('type', 'image/svg+xml');
    document.head.appendChild(link);
  }
  link.setAttribute('href', brandIconHref(value));
}
