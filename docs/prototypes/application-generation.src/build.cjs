'use strict';
// Assemble the standalone prototype from readable source parts.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname);
const out = path.resolve(root, '..', 'application-generation-demo.html');
const template = fs.readFileSync(path.join(root, 'template.html'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

if (!template.includes('/*__STYLES__*/') || !template.includes('/*__APP__*/')) {
  throw new Error('template placeholders are missing');
}
if (/<\/script/i.test(app) || /<\/style/i.test(styles)) {
  throw new Error('inline source contains a closing script/style tag');
}
const html = template.replace('/*__STYLES__*/', () => styles.trim()).replace('/*__APP__*/', () => app.trim());
fs.writeFileSync(out, html, 'utf8');
console.log(`built ${path.relative(process.cwd(), out)} (${Buffer.byteLength(html)} bytes)`);
