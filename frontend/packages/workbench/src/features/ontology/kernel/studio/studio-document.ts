import {DEMO_STUDIO_DOCUMENT} from './demo-document';
import {serializeBoot} from './demo-bridge.ts';

/** Injected after the demo script so a read-only viewer can browse without changing kernel state. */
export const STUDIO_READ_ONLY_GUARD = `<script id="oks-readonly-guard">
(function () {
  window.__METAONTO_READONLY__ = true;
  var real = window.localStorage;
  var blocked = {
    getItem: function (key) { return real.getItem(key); },
    setItem: function (key) { /* read-only viewer */ },
    removeItem: function (key) { /* read-only viewer */ },
    clear: function () { /* read-only viewer */ },
    key: function (index) { return real.key(index); },
    get length() { return real.length; }
  };
  try { Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return blocked; } }); } catch (err) { /* keep original if the frame forbids redefinition */ }
  function banner() {
    try { document.documentElement.dataset.oksReadOnly = 'true'; } catch (err) { /* ignore */ }
    if (document.getElementById('oks-readonly-banner') || !document.body) return;
    var el = document.createElement('div');
    el.id = 'oks-readonly-banner';
    el.setAttribute('role', 'status');
    el.textContent = '只读模式：当前账号没有编辑权限，修改不会保存到本体内核。';
    el.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:99999;padding:8px 16px;border:1px solid var(--moo-color-warning,var(--warning,#946516));border-radius:999px;background:var(--moo-color-warning-soft,var(--warning-soft,#fff7e8));color:var(--moo-color-text,var(--ink,#202432));font:600 13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px color-mix(in srgb,var(--moo-color-mask,#1c2336) 30%,transparent);pointer-events:none;';
    document.body.appendChild(el);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner, { once: true }); else banner();
})();
</script>`;

/**
 * Runtime theme adapter for the generated v4 prototype document.
 *
 * `demo-document.ts` is a generated snapshot and is never edited by hand. Instead, the embedded
 * prototype stylesheet is rewritten at runtime so every hard-coded light color consumes the
 * `--moo-color-*` roles injected by the workbench theme bridge. Each lookup carries the original
 * v4 token (or a neutral fallback) so the document still renders correctly without the host.
 */

type Rgb = [number, number, number, number];

const ROLE_FALLBACKS: Record<string, string> = {
  canvas: 'var(--bg)',
  shell: 'var(--surface)',
  surface: 'var(--surface)',
  'surface-soft': 'var(--surface-soft)',
  hover: 'var(--surface-hover)',
  text: 'var(--ink)',
  'text-secondary': 'var(--ink-soft)',
  muted: 'var(--muted)',
  dim: 'var(--muted)',
  border: 'var(--line)',
  'border-strong': 'var(--line-strong)',
  accent: 'var(--accent)',
  'accent-hover': 'var(--accent-hover)',
  'accent-soft': 'var(--accent-soft)',
  'accent-line': 'var(--accent-line)',
  'on-accent': '#fff',
  success: 'var(--success)',
  'success-soft': 'var(--success-soft)',
  warning: 'var(--warning)',
  'warning-soft': 'var(--warning-soft)',
  danger: 'var(--danger)',
  'danger-soft': 'var(--danger-soft)',
  mask: 'rgb(22 27 43 / 32%)',
};

function role(name: string): string {
  return `var(--moo-color-${name},${ROLE_FALLBACKS[name]})`;
}

function mix(name: string, percent: number, base: string = 'transparent'): string {
  const clamped = Math.max(1, Math.min(100, Math.round(percent)));
  return `color-mix(in srgb,${name} ${clamped}%,${base})`;
}

function parseColor(token: string): Rgb | null {
  if (token.startsWith('#')) {
    let hex = token.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map(char => char + char).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }
  const open = token.indexOf('(');
  if (open < 0 || !token.endsWith(')')) return null;
  const parts = token.slice(open + 1, -1).replace(/\//g, ' ').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (part: string): number | null => {
    const value = part.endsWith('%') ? parseFloat(part) * 2.55 : parseFloat(part);
    return Number.isFinite(value) ? value : null;
  };
  const r = channel(parts[0]);
  const g = channel(parts[1]);
  const b = channel(parts[2]);
  if (r === null || g === null || b === null) return null;
  let a = 1;
  if (parts[3] !== undefined) {
    const value = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    if (!Number.isFinite(value)) return null;
    a = value;
  }
  return [r, g, b, a];
}

function hslOf([r, g, b]: Rgb): {h: number; s: number; l: number; c: number} {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const c = max - min;
  const l = (max + min) / 2;
  const s = c === 0 ? 0 : c / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (c) {
    if (max === R) h = ((G - B) / c) % 6;
    else if (max === G) h = (B - R) / c + 2;
    else h = (R - G) / c + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return {h, s, l, c};
}

function isNeutral(color: {h: number; s: number; c: number}): boolean {
  if (color.s < 0.28) return true;
  // Slate grays carry a slight cool tint; saturated indigo accents have much larger chroma.
  return color.h >= 195 && color.h <= 290 && color.c < 0.2 && color.s < 0.45;
}

function familyOf(hue: number): 'accent' | 'success' | 'warning' | 'danger' {
  if (hue >= 200 && hue < 320) return 'accent';
  if (hue >= 88 && hue < 200) return 'success';
  if (hue >= 20 && hue < 88) return 'warning';
  return 'danger';
}

type ColorProperty = 'color' | 'fill' | 'stroke' | 'background' | 'box-shadow' | 'border' | 'outline' | 'other';

function colorProperty(prop: string): ColorProperty {
  if (prop === 'color') return 'color';
  if (prop === 'fill') return 'fill';
  if (prop === 'stroke') return 'stroke';
  if (prop === 'background' || prop === 'background-color' || prop === 'background-image') return 'background';
  if (prop === 'box-shadow' || prop === 'text-shadow' || prop === '-webkit-box-shadow') return 'box-shadow';
  if (prop === 'outline' || prop === 'outline-color') return 'outline';
  if (prop === 'border' || prop === 'border-color' || prop.startsWith('border-') || prop === 'column-rule' || prop === 'column-rule-color') return 'border';
  return 'other';
}

/** Translate one color literal into a theme-aware expression for the property that consumes it. */
export function studioThemedColor(token: string, prop: string, gradient = false): string | null {
  const rgb = parseColor(token);
  if (!rgb) return null;
  const [r, g, b, a] = rgb;
  const {h, s, l, c} = hslOf(rgb);
  const percent = a * 100;
  const kind = colorProperty(prop);
  const neutral = isNeutral({h, s, c});

  if (a < 0.995) {
    if (r >= 248 && g >= 248 && b >= 248) return mix(role('surface'), percent);
    if (l < 0.4 && s < 0.5 && kind === 'box-shadow') return mix(role('mask'), a * 400);
    if (l < 0.4 && s < 0.5 && kind === 'background') return role('mask');
    if (l < 0.4 && s < 0.5 && kind === 'border') return mix(role('text'), percent);
    if (neutral) {
      if (kind === 'box-shadow') return mix(role('mask'), a * 400);
      return mix(role('text'), percent);
    }
    const family = familyOf(h);
    if (l >= 0.82) return mix(role(`${family}-soft`), percent);
    if (kind === 'box-shadow') return mix(role(family), percent);
    if (kind === 'border' || kind === 'outline') return mix(role(family), percent * 1.7);
    return mix(role(family), percent);
  }

  if (neutral) {
    if (kind === 'color' || kind === 'fill') {
      if (l >= 0.97) return role('on-accent');
      if (l >= 0.47) return role('muted');
      if (l >= 0.28) return role('text-secondary');
      return role('text');
    }
    if (kind === 'background') {
      if (l >= 0.988) return role('surface');
      if (l >= 0.95) return role('surface-soft');
      if (l >= 0.86) return mix(role('border'), 38, role('surface'));
      if (l >= 0.72) return mix(role('border-strong'), 55, role('surface'));
      if (l < 0.3) return role('text');
      return mix(role('text'), 55, role('surface'));
    }
    if (kind === 'box-shadow') return role('mask');
    if (kind === 'stroke') return l >= 0.84 ? role('border') : role('border-strong');
    if (kind === 'outline') return role('muted');
    if (kind === 'border') {
      if (l >= 0.88) return role('border');
      if (l >= 0.76) return role('border-strong');
      return role('text-secondary');
    }
    return l >= 0.9 ? role('surface') : role('text-secondary');
  }

  const family = familyOf(h);
  if (kind === 'color' || kind === 'fill') {
    if (family === 'accent') return l >= 0.78 ? mix(role('accent'), 88, role('text')) : role('accent');
    return l >= 0.78 ? role(family) : mix(role(family), 84, role('text'));
  }
  if (kind === 'background') {
    if (family === 'accent') {
      if (gradient) {
        if (l >= 0.86) return role('accent-soft');
        if (l >= 0.72) return mix(role('accent'), 24, role('surface'));
        if (l < 0.57) return role('accent-hover');
        return role('accent');
      }
      if (l >= 0.9) return role('accent-soft');
      if (l >= 0.7) return mix(role('accent'), 22, role('surface'));
      if (l < 0.53) return role('accent-hover');
      return role('accent');
    }
    if (family === 'success') {
      if (l >= 0.86) return role('success-soft');
      if (l >= 0.68) return mix(role('success'), 18, role('surface'));
      return role('success');
    }
    if (family === 'warning') {
      if (l >= 0.86) return role('warning-soft');
      if (l >= 0.72) return mix(role('warning'), 18, role('surface'));
      return role('warning');
    }
    if (l >= 0.84) return role('danger-soft');
    if (l >= 0.7) return mix(role('danger'), 18, role('surface'));
    return role('danger');
  }
  if (kind === 'box-shadow') return mix(role(family), percent);
  if (kind === 'border' || kind === 'outline' || kind === 'stroke') {
    if (family === 'accent') return l >= 0.84 ? role('accent-line') : l >= 0.64 ? mix(role('accent'), 45, role('surface')) : role('accent');
    if (family === 'success') return l >= 0.82 ? mix(role('success'), 30, role('surface')) : role('success');
    if (family === 'warning') return l >= 0.82 ? mix(role('warning'), 30, role('surface')) : role('warning');
    return l >= 0.82 ? mix(role('danger'), 30, role('surface')) : role('danger');
  }
  return role(family);
}

function skipString(value: string, index: number): number {
  const quote = value[index];
  let i = index + 1;
  while (i < value.length) {
    if (value[i] === '\\') {
      i += 2;
      continue;
    }
    if (value[i] === quote) return i + 1;
    i++;
  }
  return i;
}

function skipBalancedParens(value: string, openIndex: number): number {
  let depth = 0;
  let i = openIndex;
  while (i < value.length) {
    if (value[i] === '"' || value[i] === "'") {
      i = skipString(value, i);
      continue;
    }
    if (value[i] === '(') depth++;
    else if (value[i] === ')') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return i;
}

function mapColorLiterals(value: string, prop: string, gradient: boolean): string {
  const hexPattern = /^#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])/i;
  let out = '';
  let i = 0;
  while (i < value.length) {
    const char = value[i];
    if (char === '"' || char === "'") {
      const end = skipString(value, i);
      out += value.slice(i, end);
      i = end;
      continue;
    }
    if (char === '/' && value[i + 1] === '*') {
      const end = value.indexOf('*/', i + 2);
      const stop = end < 0 ? value.length : end + 2;
      out += value.slice(i, stop);
      i = stop;
      continue;
    }
    const rest = value.slice(i);
    if (/^url\(/i.test(rest) && (i === 0 || !/[a-z0-9_-]/i.test(value[i - 1]))) {
      const end = skipBalancedParens(value, i + 3);
      out += value.slice(i, end);
      i = end;
      continue;
    }
    if (char === '#') {
      const match = hexPattern.exec(rest);
      if (match) {
        out += studioThemedColor(match[0], prop, gradient) ?? match[0];
        i += match[0].length;
        continue;
      }
    }
    if ((char === 'r' || char === 'R') && /^rgba?\(/i.test(rest) && (i === 0 || !/[a-z0-9_-]/i.test(value[i - 1]))) {
      const end = skipBalancedParens(value, i + 3);
      const token = value.slice(i, end);
      const themed = studioThemedColor(token, prop, gradient);
      if (themed) {
        out += themed;
        i = end;
        continue;
      }
    }
    out += char;
    i++;
  }
  return out;
}

function transformValue(prop: string, value: string): string {
  const kind = colorProperty(prop);
  if (kind === 'other') return value;
  return mapColorLiterals(value, prop, kind === 'background' && /gradient\(/i.test(value));
}

function findTopLevelColon(text: string): number {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' || char === "'") {
      i = skipString(text, i) - 1;
      continue;
    }
    if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 1;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ':' && depth === 0) return i;
  }
  return -1;
}

function transformDeclarations(block: string): string {
  let out = '';
  let start = 0;
  let depth = 0;
  const flush = (end: number, semicolon: boolean): void => {
    const chunk = block.slice(start, end);
    const colon = findTopLevelColon(chunk);
    let next = chunk;
    if (colon > 0) {
      const before = chunk.slice(0, colon);
      const prop = before.trim();
      if (prop && !prop.startsWith('--') && /^-?[a-z][a-z0-9-]*$/i.test(prop)) {
        const lead = before.slice(0, before.indexOf(prop));
        const rawValue = chunk.slice(colon + 1);
        const valueMatch = /^(\s*)([\s\S]*?)(\s*)$/.exec(rawValue);
        if (valueMatch) {
          const themed = transformValue(prop, valueMatch[2]);
          next = `${lead}${prop}:${valueMatch[1]}${themed}${valueMatch[3]}`;
        }
      }
    }
    out += next + (semicolon ? ';' : '');
  };
  for (let i = 0; i < block.length; i++) {
    const char = block[i];
    if (char === '"' || char === "'") {
      i = skipString(block, i) - 1;
      continue;
    }
    if (char === '/' && block[i + 1] === '*') {
      const end = block.indexOf('*/', i + 2);
      i = end < 0 ? block.length : end + 1;
      continue;
    }
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (char === ';' && depth === 0) {
      flush(i, true);
      start = i + 1;
    }
  }
  if (start < block.length) flush(block.length, false);
  return out;
}

function findMatchingBrace(css: string, open: number, end: number): number {
  let depth = 1;
  let i = open + 1;
  while (i < end) {
    const char = css[i];
    if (char === '"' || char === "'") {
      i = skipString(css, i);
      continue;
    }
    if (char === '/' && css[i + 1] === '*') {
      const stop = css.indexOf('*/', i + 2);
      i = stop < 0 ? end : stop + 2;
      continue;
    }
    if (char === '{') depth++;
    else if (char === '}') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return end;
}

const GROUP_AT_RULES = new Set(['media', 'supports', 'container', 'layer', 'document', 'scope', 'keyframes', '-webkit-keyframes']);

function transformRules(css: string, start: number, end: number): string {
  let out = '';
  let i = start;
  while (i < end) {
    // Find the next top-level block/semicolon boundary.
    let j = i;
    let parenDepth = 0;
    while (j < end) {
      const char = css[j];
      if (char === '"' || char === "'") {
        j = skipString(css, j);
        continue;
      }
      if (char === '/' && css[j + 1] === '*') {
        const stop = css.indexOf('*/', j + 2);
        j = stop < 0 ? end : stop + 2;
        continue;
      }
      if (char === '(') parenDepth++;
      else if (char === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (parenDepth === 0 && (char === '{' || char === ';' || char === '}')) break;
      j++;
    }
    if (j >= end) {
      out += css.slice(i, end);
      break;
    }
    if (css[j] === ';') {
      out += css.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (css[j] === '}') {
      out += css.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const prelude = css.slice(i, j);
    const close = findMatchingBrace(css, j, end);
    const inner = css.slice(j + 1, close);
    const atRule = /^@([a-z-]+)/i.exec(prelude.trim());
    if (atRule && GROUP_AT_RULES.has(atRule[1].toLowerCase())) {
      out += `${prelude}{${transformRules(css, j + 1, close)}}`;
    } else {
      out += `${prelude}{${transformDeclarations(inner)}}`;
    }
    i = close < end ? close + 1 : end;
  }
  return out;
}

/** Rewrite one CSS stylesheet so hard-coded prototype colors follow `--moo-color-*` theme roles. */
export function themeStudioCss(css: string): string {
  return transformRules(css, 0, css.length);
}

const STUDIO_WIDTH_OVERRIDES = `/* Full-width studio: the generated prototype centered its view in a 1320px column. */
#view{max-width:none;width:100%;margin-left:0;margin-right:0}`;

/**
 * Map the prototype's own root tokens onto the host theme roles while a theme is active. Rules that
 * already used the v4 variables keep working, and the slice-specific tones collapse into the four
 * semantic families (indigo/blue/violet → accent, teal → success, amber → warning, rose → danger).
 */
export const STUDIO_THEME_ALIASES = `:root[data-metaontoos-theme]{
  --bg:var(--moo-color-canvas);
  --surface:var(--moo-color-surface);
  --surface-soft:var(--moo-color-surface-soft);
  --surface-hover:var(--moo-color-hover);
  --ink:var(--moo-color-text);
  --ink-soft:var(--moo-color-text-secondary);
  --muted:var(--moo-color-muted);
  --line:var(--moo-color-border);
  --line-strong:var(--moo-color-border-strong);
  --accent:var(--moo-color-accent);
  --accent-hover:var(--moo-color-accent-hover);
  --accent-soft:var(--moo-color-accent-soft);
  --accent-line:var(--moo-color-accent-line);
  --success:var(--moo-color-success);
  --success-soft:var(--moo-color-success-soft);
  --warning:var(--moo-color-warning);
  --warning-soft:var(--moo-color-warning-soft);
  --danger:var(--moo-color-danger);
  --danger-soft:var(--moo-color-danger-soft);
  --blue:var(--moo-color-accent);
  --blue-soft:var(--moo-color-accent-soft);
  --violet:var(--moo-color-accent);
  --violet-soft:var(--moo-color-accent-soft);
  --teal:var(--moo-color-success);
  --teal-soft:var(--moo-color-success-soft);
  --amber:var(--moo-color-warning);
  --amber-soft:var(--moo-color-warning-soft);
  --rose:var(--moo-color-danger);
  --rose-soft:var(--moo-color-danger-soft);
  --slate:var(--moo-color-muted);
  --slate-soft:var(--moo-color-surface-soft);
  --shadow-sm:0 2px 5px color-mix(in srgb,var(--moo-color-mask) 14%,transparent);
  --shadow-card:0 10px 28px color-mix(in srgb,var(--moo-color-mask) 30%,transparent);
  --shadow-panel:0 12px 48px color-mix(in srgb,var(--moo-color-mask) 42%,transparent);
}`;

/** Theme and un-center the generated prototype without touching the generated snapshot. */
export function themeStudioDocument(html: string): string {
  const withReadOnly = html.replace(
    /<style(\s[^>]*)?>([\s\S]*?)<\/style>/gi,
    (match, attrs: string | undefined, css: string) => `<style${attrs ?? ''}>${themeStudioCss(css)}</style>`,
  );
  const override = `<style id="oks-theme-overrides">${STUDIO_WIDTH_OVERRIDES}\n${STUDIO_THEME_ALIASES}</style>`;
  if (/<\/head>/i.test(withReadOnly)) return withReadOnly.replace(/<\/head>/i, () => `${override}</head>`);
  return `${withReadOnly}${override}`;
}

const THEMED_DEMO_DOCUMENT = themeStudioDocument(DEMO_STUDIO_DOCUMENT);

/**
 * Build the sandboxed studio document. A replacement callback keeps `$&`, `$1` and similar sequences in
 * the serialized boot payload literal; `String.replace` with a string replacement would expand them.
 */
export function buildStudioDocument(savedRaw: string | null, readOnly: boolean): string {
  const boot = serializeBoot(savedRaw, readOnly);
  const withBoot = THEMED_DEMO_DOCUMENT.replace('__METAONTO_BOOT_JSON__', () => boot);
  return readOnly ? `${withBoot}\n${STUDIO_READ_ONLY_GUARD}` : withBoot;
}
