import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod, mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrateLegacyPresetProfile, migrateLegacyPresetText, migratePersonalProfile} from '../personal-runtime/profile-migration.mjs';

// Representative saved personal profile: CRLF, comments and !!js expressions
// surround the two renamed official rc.2x rows in two preset snapshots.
const legacyProfile=[
 '# profile-local note: tool-office is being migrated below',
 '- id: preset-standard',
 '  name: "@deepseek-ai/dsh-agent-preset"',
 '  config:',
 '    id: standard',
 '    plugins:',
 '      - id: tool-bash',
 '        name: "@deepseek-ai/dsh-tool-bash"',
 "        disabled: !!js process.platform === 'win32'",
 '      - id: tool-office',
 '        name: "@deepseek-ai/dsh-tool-office"',
 '      - id: tool-plugin-manager',
 '        name: "@deepseek-ai/dsh-plugin-manager/tools"',
 '        disabled: !!js "!ctx.get(\'profileContext\')"',
 '      - id: metaontoos-dsh-feature-policy',
 '        name: file:///opt/metaontoos/host/feature-policy/index.mjs',
 '- id: preset-ptc',
 '  name: "@deepseek-ai/dsh-agent-preset"',
 '  config:',
 '    id: ptc',
 '    plugins:',
 '      - id: tool-executor-ptc',
 '        name: "@deepseek-ai/dsh-tool-executor-ptc"',
 '      - id: present',
 '        name: "@deepseek-ai/dsh-tool-present"',
 '      - id: tool-office',
 '        name: "@deepseek-ai/dsh-tool-office"',
 '      - id: demo',
 '        config:',
 '          command: "tool-office @deepseek-ai/dsh-tool-office"',
 ''
].join('\r\n');
const migratedProfile=[
 '# profile-local note: tool-office is being migrated below',
 '- id: preset-standard',
 '  name: "@deepseek-ai/dsh-agent-preset"',
 '  config:',
 '    id: standard',
 '    plugins:',
 '      - id: tool-bash',
 '        name: "@deepseek-ai/dsh-tool-bash"',
 "        disabled: !!js process.platform === 'win32'",
 '      - id: tool-document',
 '        name: "@deepseek-ai/dsh-tool-document"',
 '      - id: tool-plugin-manager',
 '        name: "@deepseek-ai/dsh-plugin-manager/tools"',
 '        disabled: !!js "!ctx.get(\'profileContext\')"',
 '      - id: metaontoos-dsh-feature-policy',
 '        name: file:///opt/metaontoos/host/feature-policy/index.mjs',
 '- id: preset-ptc',
 '  name: "@deepseek-ai/dsh-agent-preset"',
 '  config:',
 '    id: ptc',
 '    plugins:',
 '      - id: tool-registry-ptc',
 '        name: "@deepseek-ai/dsh-tool-registry-ptc"',
 '      - id: present',
 '        name: "@deepseek-ai/dsh-tool-present"',
 '      - id: tool-document',
 '        name: "@deepseek-ai/dsh-tool-document"',
 '      - id: demo',
 '        config:',
 '          command: "tool-office @deepseek-ai/dsh-tool-office"',
 ''
].join('\r\n');

test('rc.4 profile migration updates canonical old preset rows once and preserves YAML formatting',()=>{
 const result=migrateLegacyPresetText(legacyProfile);
 assert.equal(result.changes.length,3);
 assert.deepEqual(result.changes.map(change=>`${change.fromId}->${change.toId}`),[
  'tool-office->tool-document',
  'tool-executor-ptc->tool-registry-ptc',
  'tool-office->tool-document',
 ]);
 assert.equal(result.text,migratedProfile);
 assert.equal(result.text.replace(/\r\n/g,'').includes('\n'),false,'CRLF must be preserved');
 assert.match(result.text,/# profile-local note: tool-office is being migrated below\r\n/);
 assert.match(result.text,/disabled: !!js "!ctx\.get\('profileContext'\)"\r\n/);
 assert.equal(result.text.split('\r\n').length,legacyProfile.split('\r\n').length,'line layout must not change');
 const again=migrateLegacyPresetText(result.text);
 assert.deepEqual(again,{text:result.text,changes:[]});
});

test('profile migration never rewrites customized rows, other packages or commented examples',()=>{
 const source=[
  '- id: tool-office',
  '  name: "@my/office-plugin"',
  '- id: custom-tool-office',
  '  name: "@deepseek-ai/dsh-tool-office"',
  '- id: tool-executor-ptc',
  '  name: "@my/ptc-plugin"',
  '- id: custom-executor',
  '  name: "@deepseek-ai/dsh-tool-executor-ptc"',
  '# - id: tool-office',
  '#   name: "@deepseek-ai/dsh-tool-office"',
  '- id: tool-document',
  '  name: "@deepseek-ai/dsh-tool-document"',
  '- id: tool-registry-ptc',
  '  name: "@deepseek-ai/dsh-tool-registry-ptc"',
  '- id: text-payload',
  '  config: {command: "tool-office @deepseek-ai/dsh-tool-office"}',
  '',
 ].join('\n');
 const result=migrateLegacyPresetText(source);
 assert.deepEqual(result.changes,[]);
 assert.equal(result.text,source);
});

test('profile migration fails closed on malformed YAML instead of partially writing',()=>{
 assert.throws(
  ()=>migrateLegacyPresetText('- id: tool-office\n  name: "@deepseek-ai/dsh-tool-office"\n  config: [unterminated\n'),
  /cannot be migrated safely/,
 );
});

test('personal profile file migration is atomic, idempotent and ignores a missing profile',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'metaontoos-profile-migration-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const profileDir=join(directory,'profiles','web');
 await mkdir(profileDir,{recursive:true});
 const file=join(profileDir,'cordis.patch.yml');
 assert.deepEqual(await migrateLegacyPresetProfile(file),{file,changed:false,changes:[]});
 await writeFile(file,legacyProfile,'utf8');
 await chmod(file,0o600);
 const first=await migrateLegacyPresetProfile(file);
 assert.equal(first.changed,true);
 assert.equal(first.changes.length,3);
 assert.equal(await readFile(file,'utf8'),migratedProfile);
 assert.deepEqual(await readdir(profileDir),['cordis.patch.yml'],'temporary migration file must not remain');
 if(process.platform!=='win32')assert.equal((await stat(file)).mode&0o777,0o600);
 const second=await migrateLegacyPresetProfile(file);
 assert.equal(second.changed,false);
 assert.deepEqual(second.changes,[]);
 assert.equal(await readFile(file,'utf8'),migratedProfile);
});

test('personal runtime startup hook migrates the saved web profile before the official loader reads it',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'metaontoos-profile-hook-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const profileDir=join(directory,'profiles','web');
 await mkdir(profileDir,{recursive:true});
 const file=join(profileDir,'cordis.patch.yml');
 await writeFile(file,legacyProfile,'utf8');
 const warnings=[];
 const first=await migratePersonalProfile({DSH_HOME:directory},{warn:message=>warnings.push(message)});
 assert.equal(first.changed,true);
 assert.equal(await readFile(file,'utf8'),migratedProfile);
 assert.equal(warnings.length,4);
 assert.match(warnings[0],/Migrated 3 legacy DSH preset plugin row\(s\)/);
 assert.deepEqual(warnings.slice(1),[
  '[metaontoos] tool-office (@deepseek-ai/dsh-tool-office) -> tool-document (@deepseek-ai/dsh-tool-document)',
  '[metaontoos] tool-executor-ptc (@deepseek-ai/dsh-tool-executor-ptc) -> tool-registry-ptc (@deepseek-ai/dsh-tool-registry-ptc)',
  '[metaontoos] tool-office (@deepseek-ai/dsh-tool-office) -> tool-document (@deepseek-ai/dsh-tool-document)',
 ]);
 const second=await migratePersonalProfile({DSH_HOME:directory},{warn:message=>warnings.push(message)});
 assert.equal(second.changed,false);
 assert.equal(warnings.length,4,'a migrated profile must not log another migration on restart');
});
