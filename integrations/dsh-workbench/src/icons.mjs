import React from 'react';

// A single 24-unit drawing grid for navigation, statistics, actions and module icons.
const shapes = {
  home: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 3 }], ['path', { d: 'M3 9h18M9 9v12' }]],
  ontology: [['rect', { x: 9, y: 2.5, width: 6, height: 6, rx: 1.8 }], ['rect', { x: 2.5, y: 15.5, width: 6, height: 6, rx: 1.8 }], ['rect', { x: 15.5, y: 15.5, width: 6, height: 6, rx: 1.8 }], ['path', { d: 'M12 8.5v3.5m-6.5 3.5V12h13v3.5' }]],
  object: [['path', { d: 'm12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z' }], ['path', { d: 'm4 7.5 8 4.5 8-4.5M12 12v9M8 5.25l8 4.5' }]],
  relations: [['circle', { cx: 5, cy: 5, r: 2.5 }], ['circle', { cx: 19, cy: 5, r: 2.5 }], ['circle', { cx: 12, cy: 19, r: 2.5 }], ['path', { d: 'M7.5 5h9M6.2 7.3l4.6 9.4m6.9-9.4-4.6 9.4' }]],
  data: [['ellipse', { cx: 12, cy: 5, rx: 8, ry: 3 }], ['path', { d: 'M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7' }]],
  ai: [['path', { d: 'm12 4 2.3 5.7L20 12l-5.7 2.3L12 20l-2.3-5.7L4 12l5.7-2.3L12 4ZM20 2v4m-2-2h4M3 18v4m-2-2h4' }]],
  app: [['rect', { x: 3, y: 3, width: 7, height: 7, rx: 2 }], ['rect', { x: 14, y: 3, width: 7, height: 7, rx: 2 }], ['rect', { x: 3, y: 14, width: 7, height: 7, rx: 2 }], ['rect', { x: 14, y: 14, width: 7, height: 7, rx: 2 }]],
  settings: [['path', { d: 'M3 5h3m5 0h10M3 12h10m5 0h3M3 19h4m5 0h9' }], ['circle', { cx: 8.5, cy: 5, r: 2.5 }], ['circle', { cx: 15.5, cy: 12, r: 2.5 }], ['circle', { cx: 9.5, cy: 19, r: 2.5 }]],
  message: [['path', { d: 'M21 11.5a8.4 8.4 0 0 1-8.5 8.5H8l-5 2 1.7-5A8.5 8.5 0 1 1 21 11.5Z' }], ['path', { d: 'M8 10h8M8 14h5' }]],
  user: [['circle', { cx: 12, cy: 8, r: 3.5 }], ['path', { d: 'M4.5 21v-2a7.5 7.5 0 0 1 15 0v2' }]],
  external: [['path', { d: 'M14 3h7v7m0-7-10 10M10 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-4' }]],
  arrow: [['path', { d: 'M4 12h16m-6-6 6 6-6 6' }]],
  'chevron-down': [['path', { d: 'm6 9 6 6 6-6' }]],
  'chevron-right': [['path', { d: 'm9 6 6 6-6 6' }]],
  refresh: [['path', { d: 'M20 7a9 9 0 1 0 .5 9M20 3v5h-5' }]],
  info: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 11v6M12 7h.01' }]],
  semantic: [['path', { d: 'M12 5c-2-1.5-5.5-2-9-1v15c3.5-1 7-.5 9 1 2-1.5 5.5-2 9-1V4c-3.5-1-7-.5-9 1Zm0 0v15M6 8h3m-3 4h3m6-4h3m-3 4h3' }]],
  flow: [['rect', { x: 8, y: 2, width: 8, height: 5, rx: 1.5 }], ['rect', { x: 2, y: 17, width: 8, height: 5, rx: 1.5 }], ['rect', { x: 14, y: 17, width: 8, height: 5, rx: 1.5 }], ['path', { d: 'M12 7v5m-6 5v-5h12v5' }]],
  binding: [['path', { d: 'm10 13 4-4m-5 7-1.5 1.5a4.2 4.2 0 0 1-6-6L6 7a4.2 4.2 0 0 1 6 0m0 10a4.2 4.2 0 0 0 6 0l4.5-4.5a4.2 4.2 0 0 0-6-6L15 8' }]],
  history: [['path', { d: 'M3 5v5h5m-5 0a9 9 0 1 1 .5 7M12 7v5l3 2' }]],
  task: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 4 }], ['path', { d: 'm7.5 12 3 3 6-6.5' }]],
  checklist: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }], ['path', { d: 'm7 9 1.5 1.5L11 8m3.5 1h2.5M7 15h.01M11 15h6' }]],
  shield: [['path', { d: 'M12 3 4.5 6v5.5c0 4.5 3.1 7.7 7.5 9.5 4.4-1.8 7.5-5 7.5-9.5V6L12 3Z' }], ['path', { d: 'm8.5 12 2.4 2.4 4.6-4.8' }]],
  layers: [['path', { d: 'm12 3 9 4.5-9 4.5-9-4.5L12 3Z' }], ['path', { d: 'm3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5' }]],
  folder: [['path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' }]],
  book: [['path', { d: 'M2 5.5c3.5-1 6.8-.5 10 1.5 3.2-2 6.5-2.5 10-1.5v13c-3.5-1-6.8-.5-10 1.5-3.2-2-6.5-2.5-10-1.5v-13Z' }], ['path', { d: 'M12 7v13' }]],
  bookmark: [['path', { d: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z' }]],
  rocket: [['path', { d: 'M12 2.5c3 2 5.5 5.5 5.5 9.5L14 16h-4l-3.5-4c0-4 2.5-7.5 5.5-9.5Z' }], ['path', { d: 'M9 19c0 1.5-.8 2.5-3 2.5.5-1 .4-2.2 1-3M15 19c0 1.5.8 2.5 3 2.5-.5-1-.4-2.2-1-3' }], ['circle', { cx: 12, cy: 10, r: 1.5 }]],
  cloud: [['path', { d: 'M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 8.4 4.8 4.8 0 0 0 7 18Z' }]],
  server: [['rect', { x: 3, y: 4, width: 18, height: 7, rx: 2 }], ['rect', { x: 3, y: 13, width: 18, height: 7, rx: 2 }], ['path', { d: 'M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6' }]],
  trend: [['path', { d: 'm3 17 6-6 4 4 8-9' }], ['path', { d: 'M15 6h6v6' }]],
  gauge: [['path', { d: 'M4.2 18a9 9 0 1 1 15.6 0' }], ['path', { d: 'm12 14 4.5-5' }], ['circle', { cx: 12, cy: 14, r: 1.5 }]],
  sliders: [['path', { d: 'M4 7h10m4 0h2M4 17h2m4 0h10' }], ['circle', { cx: 16, cy: 7, r: 2 }], ['circle', { cx: 8, cy: 17, r: 2 }]],
  bot: [['rect', { x: 4, y: 8, width: 16, height: 12, rx: 3 }], ['path', { d: 'M12 8V4H8M2 14h2m16 0h2M9 13v2M15 13v2' }]],
  terminal: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }], ['path', { d: 'm7 9 3 3-3 3m5 0h5' }]],
  skill: [['path', { d: 'M13 2 4.5 13H11l-1 9 8.5-11H12l1-9Z' }]],
  sparkles: [['path', { d: 'm11 3 1.8 4.7L17.5 9.5l-4.7 1.8L11 16l-1.8-4.7L4.5 9.5l4.7-1.8L11 3Z' }], ['path', { d: 'm18 14 .9 2.1L21 17l-2.1.9L18 20l-.9-2.1L15 17l2.1-.9L18 14Z' }]],
  list: [['path', { d: 'M8 6h13M8 12h13M8 18h13' }], ['path', { d: 'M3.5 6h.01M3.5 12h.01M3.5 18h.01' }]],
  flask: [['path', { d: 'M9 3h6M10 3v6.5L4.8 18a2 2 0 0 0 1.8 3h10.8a2 2 0 0 0 1.8-3L14 9.5V3' }], ['path', { d: 'M7.5 15h9' }]],
  brain: [['path', { d: 'M9.5 4a3 3 0 0 0-5.3 2 3 3 0 0 0-.7 5.6A3.2 3.2 0 0 0 6 17.5a3 3 0 0 0 5.5 1.8V5.5A2 2 0 0 0 9.5 4ZM14.5 4a3 3 0 0 1 5.3 2 3 3 0 0 1 .7 5.6 3.2 3.2 0 0 1-2.5 5.9 3 3 0 0 1-5.5 1.8V5.5A2 2 0 0 1 14.5 4Z' }], ['path', { d: 'M7 9h2.5M14.5 9H17M6.5 14H10M14 14h3.5' }]],
  'bar-chart': [['path', { d: 'M4 20h16' }], ['rect', { x: 5, y: 12, width: 3, height: 8, rx: 1 }], ['rect', { x: 10.5, y: 5, width: 3, height: 15, rx: 1 }], ['rect', { x: 16, y: 9, width: 3, height: 11, rx: 1 }]],
  puzzle: [['path', { d: 'M6 4h5v3a2 2 0 1 0 4 0V4h3a1 1 0 0 1 1 1v4h-3a2 2 0 1 0 0 4h3v3a1 1 0 0 1-1 1h-4v3a2 2 0 1 1-4 0v-3H6a1 1 0 0 1-1-1v-4h3a2 2 0 1 0 0-4H5V5a1 1 0 0 1 1-1Z' }]],
};

export const PLATFORM_ICON_NAMES = Object.freeze(Object.keys(shapes));

const h = React.createElement;
const svgProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };

/** @param {{ name: keyof typeof shapes, size?: number, className?: string }} props */
export function PlatformIcon({ name, size = 20, className = '' }) {
  return h('svg', { ...svgProps, width: size, height: size, className: `metaontoos-icon ${className}`.trim(), 'data-metaontoos-icon': name, style: { display: 'block', flexShrink: 0 } },
    ...shapes[name].map(([tag, attributes], index) => h(tag, { ...attributes, key: index })));
}

/** Create the same trusted drawing in an existing same-origin module document. */
export function createModuleIcon(doc, name, size = 18) {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ ...svgProps, width: size, height: size, 'data-metaontoos-icon': name })) {
    const attribute = { strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin' }[key] || key;
    svg.setAttribute(attribute, String(value));
  }
  for (const [tag, attributes] of shapes[name]) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    svg.appendChild(node);
  }
  return svg;
}
