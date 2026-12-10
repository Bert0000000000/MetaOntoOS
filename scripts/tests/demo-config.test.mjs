import assert from 'node:assert/strict';
import test from 'node:test';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {
  validateDemoConfig,
  assertDemoPrivateConfig,
  deriveDemoPrivateConfig,
  sha256,
  DEMO_WORKSPACE_ID,
  DEMO_OPERATOR_ID,
  DEMO_PLATFORM_PORT,
  DEMO_API_PORT,
  DEMO_NAMESPACE,
  DEMO_BUCKET,
  DEMO_BOOTSTRAP_EMAIL,
  demoPublicOrigin,
} from '../demo-config.mjs';

const checkout=resolve(tmpdir(),'metaontoos-demo-checkout');
const runtimeRoot=resolve(tmpdir(),'metaontoos-demo-runtime');
const validConfig={
  schemaVersion:1,
  sourceRoot:checkout,
  runtimeRoot,
  host:'127.0.0.1',
  platformPort:DEMO_PLATFORM_PORT,
  apiPort:DEMO_API_PORT,
  platformDirectory:'.local/demo',
  workspaceId:DEMO_WORKSPACE_ID,
  operatorId:DEMO_OPERATOR_ID,
  pinSha:'96d5d2af087d6bdfacc00e2e68f6267030aa462b',
};

test('the demo manifest accepts the designed topology',()=>{
  assert.doesNotThrow(()=>validateDemoConfig({...validConfig},checkout));
});

test('the demo manifest rejects a checkout, port, identity or runtime drift',()=>{
  const cases=[
    ['sourceRoot',{sourceRoot:resolve(tmpdir(),'somewhere-else')}],
    ['runtimeRoot inside the checkout',{runtimeRoot:resolve(checkout,'runtime')}],
    ['platform port',{platformPort:3103}],
    ['api port',{apiPort:3104}],
    ['workspace',{workspaceId:'local-ontology'}],
    ['operator',{operatorId:'local-operator'}],
    ['platform directory',{platformDirectory:'.local/development'}],
    ['pin',{pinSha:'main'}],
  ];
  for(const [label,patch] of cases){
    assert.throws(()=>validateDemoConfig({...validConfig,...patch},checkout),undefined,label);
  }
});

function developmentFixture(){
  return {
    databaseUrl:'postgresql://metaontoos_ontology_app:secret@127.0.0.1:56422/postgres',
    apiToken:'a'.repeat(64),
    port:3104,
    workspaceId:'local-ontology',
    operatorId:'local-operator',
    vaultKey:'b'.repeat(43),
    webOrigin:'http://127.0.0.1:3103',
    auth:{url:'https://127.0.0.1:56421',anonKey:'anon-key-value-that-is-long-enough',serviceRoleKey:'service-role-key-that-is-long-enough',caFile:'D:/Hermes/Runtime/MetaOntoOS/desktop/tls/ca.crt',bootstrapEmail:'admin@metaontoos.com',bootstrapTokenHash:'c'.repeat(64),devLogin:{email:'admin@metaontoos.com',password:'Ab11111111111..'}},
    ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:57443',username:'neo4j',password:'k'.repeat(43),namespace:'metaontoos_local'},
    objectStorage:{origin:'https://127.0.0.1:56421',serviceKey:'storage-key',bucket:'originals'},
    embedding:{provider:'dashscope',origin:'https://example.invalid',path:'/v1/embed',apiKey:'sk-test',model:'m',dimension:1024,metric:'cosine'},
  };
}

test('the derived private configuration isolates identity, namespace, bucket and ports',()=>{
  const development=developmentFixture();
  const {config,credentials}=deriveDemoPrivateConfig(development,{random:size=>Buffer.alloc(size,7)});
  assert.equal(config.demo,true);
  assert.equal(config.port,DEMO_API_PORT);
  assert.equal(config.webOrigin,`http://127.0.0.1:${DEMO_PLATFORM_PORT}`);
  assert.equal(config.workspaceId,DEMO_WORKSPACE_ID);
  assert.equal(config.operatorId,DEMO_OPERATOR_ID);
  assert.equal(config.ontologyKernel.namespace,DEMO_NAMESPACE);
  assert.equal(config.ontologyKernel.origin,development.ontologyKernel.origin);
  assert.equal(config.ontologyKernel.password,development.ontologyKernel.password);
  assert.equal(config.objectStorage.bucket,DEMO_BUCKET);
  assert.equal(config.objectStorage.serviceKey,development.objectStorage.serviceKey);
  assert.equal(config.databaseUrl,development.databaseUrl);
  assert.equal(config.auth.bootstrapEmail,DEMO_BOOTSTRAP_EMAIL);
  assert.deepEqual(config.auth.devLogin,{email:DEMO_BOOTSTRAP_EMAIL,password:credentials.password});
  assert.equal(config.auth.bootstrapTokenHash,sha256(credentials.bootstrapToken));
  assert.deepEqual(config.embedding,development.embedding);
  assert.deepEqual(config.legacyModeling,{mode:'retired'});
  assert.match(config.apiToken,/^[a-f0-9]{64}$/);
  assert.match(config.vaultKey,/^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(config.apiToken,development.apiToken,'the demo API token must not reuse the fixed instance token');
  assert.notEqual(config.vaultKey,development.vaultKey,'the demo vault key must not reuse the fixed instance key');
  assert.equal(credentials.email,DEMO_BOOTSTRAP_EMAIL);
  assert.ok(credentials.password.length>=12&&credentials.password.length<=128);
  assert.match(credentials.password,/[a-z]/);
  assert.match(credentials.password,/[A-Z]/);
  assert.match(credentials.password,/[0-9]/);
  assert.match(credentials.password,/[\W_]/);
  assert.match(credentials.bootstrapToken,/^[A-Za-z0-9_-]{43}$/);
});

test('deriving refuses an incomplete fixed configuration',()=>{
  assert.throws(()=>deriveDemoPrivateConfig({databaseUrl:'postgresql://x@127.0.0.1:56422/postgres'}));
});

test('the demo guards refuse a configuration that points at the fixed environment',()=>{
  const development=developmentFixture();
  const {config}=deriveDemoPrivateConfig(development,{random:size=>Buffer.alloc(size,7)});
  assert.equal(assertDemoPrivateConfig(config),config);
  const cases=[
    ['demo flag',{demo:false}],
    ['port',{port:3104}],
    ['workspace',{workspaceId:'local-ontology'}],
    ['operator',{operatorId:'local-operator'}],
    ['web origin',{webOrigin:'http://127.0.0.1:3103'}],
    ['namespace',{ontologyKernel:{...config.ontologyKernel,namespace:'metaontoos_local'}}],
    ['bucket',{objectStorage:{...config.objectStorage,bucket:'originals'}}],
    ['bootstrap administrator',{auth:{...config.auth,bootstrapEmail:'admin@metaontoos.com'}}],
  ];
  for(const [label,patch] of cases){
    assert.throws(()=>assertDemoPrivateConfig({...config,...patch}),undefined,label);
  }
});

test('public demo origin comes from METAONTOOS_DEMO_PUBLIC_ORIGIN and must be a bare HTTPS origin',()=>{
  assert.equal(demoPublicOrigin({}),'http://127.0.0.1:3107');
  assert.equal(demoPublicOrigin({METAONTOOS_DEMO_PUBLIC_ORIGIN:'https://demo.example.com'}),'https://demo.example.com');
  assert.throws(()=>demoPublicOrigin({METAONTOOS_DEMO_PUBLIC_ORIGIN:'https://demo.example.com/app'}),/origin/);
  assert.throws(()=>demoPublicOrigin({METAONTOOS_DEMO_PUBLIC_ORIGIN:'http://demo.example.com'}),/HTTPS/);
  assert.throws(()=>demoPublicOrigin({METAONTOOS_DEMO_PUBLIC_ORIGIN:'not a url'}),/absolute origin/);
});

test('derived config uses the configured public origin and rejects a loopback origin in public mode',()=>{
  const development=developmentFixture();
  const derived=deriveDemoPrivateConfig(development,{random:size=>Buffer.alloc(size,7),publicOrigin:'https://demo.example.com'});
  assert.equal(derived.config.webOrigin,'https://demo.example.com');
  const previous=process.env.METAONTOOS_DEMO_PUBLIC_ORIGIN;
  process.env.METAONTOOS_DEMO_PUBLIC_ORIGIN='https://demo.example.com';
  try{
    assert.doesNotThrow(()=>assertDemoPrivateConfig(derived.config));
    assert.throws(()=>assertDemoPrivateConfig({...derived.config,webOrigin:'http://127.0.0.1:3107'}),/web origin/);
  }finally{
    if(previous===undefined)delete process.env.METAONTOOS_DEMO_PUBLIC_ORIGIN;
    else process.env.METAONTOOS_DEMO_PUBLIC_ORIGIN=previous;
  }
});