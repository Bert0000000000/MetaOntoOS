import test from 'node:test';
import assert from 'node:assert/strict';
import {panelForWorkbenchPath,panelFromWorkbenchSearch,panelForWorkbenchEntry,aiAreaForWorkbenchPath,aiAreaFromWorkbenchSearch} from '../src/workbench-deep-link.mjs';

test('workbench center paths map to their panel ids', () => {
  assert.equal(panelForWorkbenchPath('/workbench/ontology/model'),'metaontoos-center-ONTO');
  assert.equal(panelForWorkbenchPath('/workbench/data/catalog'),'metaontoos-center-DATA');
  assert.equal(panelForWorkbenchPath('/workbench/ai/knowledge'),'metaontoos-center-AI');
  assert.equal(panelForWorkbenchPath('/workbench/application/proposals'),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchPath('/workbench/apps'),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchPath('/workbench/shared/policies'),'metaontoos-center-SHARED');
});

test('only explicit known panels are accepted from the query string', () => {
  assert.equal(panelFromWorkbenchSearch('?panel=metaontoos-center-DATA'),'metaontoos-center-DATA');
  assert.equal(panelFromWorkbenchSearch('?panel=metaontoos-center-ONTO&tab=model'),'metaontoos-center-ONTO');
  assert.equal(panelFromWorkbenchSearch('?panel=metaontoos-home'),'metaontoos-home');
  assert.equal(panelFromWorkbenchSearch('?panel=../../etc'),null);
  assert.equal(panelFromWorkbenchSearch(''),null);
});

test('unknown or asset paths do not invent a panel', () => {
  assert.equal(panelForWorkbenchPath('/workbench'),null);
  assert.equal(panelForWorkbenchPath('/workbench/'),null);
  assert.equal(panelForWorkbenchPath('/workbench/assets/index-abc.js'),null);
  assert.equal(panelForWorkbenchPath('/workbench/unknown/page'),null);
});

test('a self-built application runtime resumes after refresh without overriding explicit entry links', () => {
  assert.equal(panelForWorkbenchEntry('', '/workbench', true),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchEntry('', '/workbench/', true),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchEntry('', '/workbench', false),'metaontoos-home');
  assert.equal(panelForWorkbenchEntry('?panel=metaontoos-center-DATA', '/workbench', true),'metaontoos-center-DATA');
  assert.equal(panelForWorkbenchEntry('', '/workbench/apps', false),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchEntry('', '/workbench/unknown', true),null);
});

test('a copied runtime app link opens the application center in a fresh session without overriding explicit panels', () => {
  const appId='6e9c1a4e-4f8d-4a4d-8b7d-67c2fd8e3a11';
  assert.equal(panelForWorkbenchEntry(`?panel=metaontoos-center-APP&app=${appId}`, '/workbench', false),'metaontoos-center-APP');
  assert.equal(panelForWorkbenchEntry(`?app=${appId}`, '/workbench', false),'metaontoos-center-APP','after the host strips panel the refresh still resolves the runtime');
  assert.equal(panelForWorkbenchEntry(`?panel=metaontoos-center-DATA&app=${appId}`, '/workbench', false),'metaontoos-center-DATA','explicit unrelated panel wins');
  assert.equal(panelForWorkbenchEntry('?app=not-an-application-id', '/workbench', false),'metaontoos-home','untrusted app values do not select the center');
  assert.equal(panelForWorkbenchEntry(`?app=${appId}`, '/workbench/unknown', false),null);
});

test('AI sub-paths keep a validated area and never leak arbitrary values', () => {
  assert.equal(aiAreaForWorkbenchPath('/workbench/ai/knowledge'),'knowledge');
  assert.equal(aiAreaForWorkbenchPath('/workbench/ai/tasks/123'),'tasks');
  assert.equal(aiAreaForWorkbenchPath('/workbench/ai'),null);
  assert.equal(aiAreaForWorkbenchPath('/workbench/ai/unknown'),null);
  assert.equal(aiAreaFromWorkbenchSearch('?panel=metaontoos-center-AI&area=knowledge'),'knowledge');
  assert.equal(aiAreaFromWorkbenchSearch('?area=../../etc'),null);
  assert.equal(aiAreaFromWorkbenchSearch(''),null);
});
