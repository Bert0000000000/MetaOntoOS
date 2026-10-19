import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const { buildSync } = integrationRequire('esbuild');
const bundle = buildSync({
  stdin: {
    contents: `export { layoutConceptSchema, positionSchemaNodes } from './features/ontology/schema/schema-layout.ts';`,
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const compiled = { exports: {} };
compileFunction(bundle.outputFiles[0].text, ['require', 'module', 'exports'])(require, compiled, compiled.exports);
const { layoutConceptSchema, positionSchemaNodes } = compiled.exports;

test('reused schema layout retains hierarchy and business directions, self loops and dragged edge routes', () => {
 const nodes=[{id:'parent'},{id:'child'},{id:'third'}];
 const edges=[{id:'hierarchy',source:'child',target:'parent'},{id:'business',source:'parent',target:'third'},{id:'reverse',source:'third',target:'parent'},{id:'self',source:'child',target:'child'}];
 const graph=layoutConceptSchema(nodes,edges,1.7);
 assert.equal(graph.nodes().length,3);
 for(const e of edges){const edge=graph.edge(e.source,e.target,e.id);assert.ok(edge);assert.ok(edge.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));}
 const parent=graph.node('parent');
 const moved=positionSchemaNodes(graph,{parent:{x:parent.x+50,y:parent.y+20}});
 assert.equal(moved.node('parent').x,parent.x+50);
 assert.notDeepEqual(moved.edge('child','parent','hierarchy').points,graph.edge('child','parent','hierarchy').points);
 assert.deepEqual(moved.edge('child','child','self').points,graph.edge('child','child','self').points);
});
