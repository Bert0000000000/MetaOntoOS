import test from 'node:test';
import assert from 'node:assert/strict';
import {observeOntologyObjectNavigation} from '../src/agent-chart-navigation.mjs';
test('chart object navigation selects the ontology panel and business-object links select the data panel',()=>{
 const target=new EventTarget();target.location={hash:'#ontology-object=orders',origin:'http://127.0.0.1:3103'};const opened=[];
 const stop=observeOntologyObjectNavigation(target,id=>opened.push(id));assert.deepEqual(opened,['metaontoos-center-ONTO']);
 target.location.hash='#ontology-object=customer';target.dispatchEvent(new Event('hashchange'));assert.equal(opened.length,2);
 target.location.hash='#data-object=record-1';target.dispatchEvent(new Event('hashchange'));assert.deepEqual(opened.slice(-1),['metaontoos-center-DATA']);
 target.location.hash='#ontology-archive';target.dispatchEvent(new Event('hashchange'));assert.deepEqual(opened.slice(-1),['metaontoos-center-ONTO']);
 for(const hash of ['#ontology-object=../secret','#ontology-recognition=task','#ontology-object=https%3A%2F%2Fevil','#data-object=../secret','#ontology-archive-evil']){target.location.hash=hash;target.dispatchEvent(new Event('hashchange'));}assert.equal(opened.length,4);
 stop();target.location.hash='#ontology-object=orders';target.dispatchEvent(new Event('hashchange'));assert.equal(opened.length,4);
});
