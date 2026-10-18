import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_ICON_PATH, applyBrandToDocument, brandAssetUrl, brandFromSnapshot, defaultBrand, fetchPublishedBrand} from '../src/framework/brand-runtime.mjs';

function fakeDocument(existingLink) {
  const head = {children: [], appendChild(node) { this.children.push(node); }};
  const element = () => ({attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }});
  return {title: 'old', head, querySelector: () => existingLink ?? null, createElement: element};
}

test('brand runtime applies the published title and icon without trusting a stale favicon', () => {
  const document = fakeDocument();
  const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
  applyBrandToDocument({...defaultBrand, platformName: '验收品牌', iconSvg: icon}, document);
  assert.equal(document.title, '验收品牌');
  assert.equal(document.head.children.length, 1);
  assert.equal(document.head.children[0].attributes.rel, 'icon');
  assert.equal(document.head.children[0].attributes.type, 'image/svg+xml');
  assert.equal(document.head.children[0].attributes.href, brandAssetUrl(icon));
  assert.match(document.head.children[0].attributes.href, /^data:image\/svg\+xml;charset=utf-8,/);
});

test('brand runtime updates an existing icon link and falls back to the packaged icon', () => {
  const link = {attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }};
  const document = fakeDocument(link);
  applyBrandToDocument({...defaultBrand, platformName: 'HuntianOS', iconSvg: ''}, document);
  assert.equal(link.attributes.href, DEFAULT_ICON_PATH);
  assert.equal(document.head.children.length, 0);
});

test('brand snapshot reader uses only the published brand and keeps defaults for legacy state', () => {
  assert.deepEqual(brandFromSnapshot({state: {brand: {draft: {...defaultBrand, platformName: '草稿'}, effective: {...defaultBrand, platformName: '已发布'}, version: 2}}}), {...defaultBrand, platformName: '已发布'});
  assert.deepEqual(brandFromSnapshot({state: {}}), defaultBrand);
});

test('published brand read uses the authenticated host route and rejects unavailable responses', async () => {
  const brand={...defaultBrand,platformName:'验收工作台'};
  let request;
  assert.deepEqual(await fetchPublishedBrand(async (url, options) => {
    request={url,options};
    return Response.json({version:2,brand});
  }),brand);
  assert.equal(request.url,'/metaontoos-platform/brand');
  assert.equal(request.options.credentials,'same-origin');
  assert.equal(request.options.cache,'no-store');
  await assert.rejects(fetchPublishedBrand(async () => new Response('{}',{status:503})),/品牌/);
});
