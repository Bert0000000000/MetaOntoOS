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
};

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
