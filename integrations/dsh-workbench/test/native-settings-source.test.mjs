import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';

test('platform integration leaves pinned native settings slots and stylesheet untouched',async()=>{
 const source=await readFile(new URL('../src/client.tsx',import.meta.url),'utf8');
 for(const marker of ['PersonalSettingsLauncher','personalSettingsStyles','personal-settings.css','__METAONTOOS_DSH_ADMINISTRATION__',"ctx.slots.inject('settings.","#personal-settings"] )assert.equal(source.includes(marker),false,marker);
 await assert.rejects(access(new URL('../src/framework/personal-settings.css',import.meta.url)));
 for(const marker of ['registerPlatformTheme(ctx)','metaontoos-account','metaontoos-center-'])assert.ok(source.includes(marker),marker);
});
