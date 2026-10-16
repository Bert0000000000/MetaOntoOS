import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivationInspector} from './activation-inspector.mjs';

test('distinct frozen activations reusing one Docker name each run inspection',async()=>{
 const inspected=[];
 const inspect=createActivationInspector(async activation=>{inspected.push(activation);});
 const first=Object.freeze({id:'same-native-name'}),second=Object.freeze({id:'same-native-name'});
 await Promise.all([inspect(first),inspect(first)]);await inspect(second);await inspect(second);
 assert.deepEqual(inspected,[first,second]);
});
