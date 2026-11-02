import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ObjectStore} from '../src/storage/object-store.ts';

const sha = 'a'.repeat(64);
const config = {origin: 'https://storage.example.test', serviceKey: 'service-key', bucket: 'originals'};

const recorder = (respond: (url: string, init: RequestInit) => Response) => {
  const calls: Array<{url: string; init: RequestInit}> = [];
  const fetcher = (async (url: any, init: any) => {
    calls.push({url: String(url), init});
    return respond(String(url), init);
  }) as unknown as typeof fetch;
  return {calls, fetcher};
};

test('objects are addressed by workspace and content hash', () => {
  const store = new ObjectStore(config);
  assert.equal(store.key('ws-1', sha), `ws-1/${sha}`);
  assert.throws(() => store.key('ws/1', sha), /INVALID_WORKSPACE_ID/);
  assert.throws(() => store.key('ws-1', 'not-a-hash'), /INVALID_CONTENT_HASH/);
});

test('configuration is validated rather than trusted', () => {
  assert.throws(() => new ObjectStore({...config, origin: 'ftp://x'}), /INVALID_OBJECT_STORE_ORIGIN/);
  assert.throws(() => new ObjectStore({...config, bucket: 'bad bucket'}), /INVALID_OBJECT_STORE_BUCKET/);
  assert.throws(() => new ObjectStore({...config, serviceKey: ''}), /MISSING_OBJECT_STORE_KEY/);
});

test('put writes the exact path, never overwrites, and never leaks the key into the URL', async () => {
  const {calls, fetcher} = recorder(() => new Response('', {status: 200}));
  const key = await new ObjectStore(config, fetcher).put('ws-1', sha, new Uint8Array([1, 2, 3]), 'application/pdf');
  assert.equal(key, `ws-1/${sha}`);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `https://storage.example.test/storage/v1/object/originals/ws-1/${sha}`);
  assert.equal(calls[0].init.method, 'POST');
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer service-key');
  assert.equal(headers['x-upsert'], 'false', 'a content-addressed write must never overwrite');
  assert.equal(calls[0].url.includes('service-key'), false);
});

test('re-uploading identical bytes is accepted, whatever status the service picks', async () => {
  // Supabase Storage answers 400/KeyAlreadyExists for a duplicate, not 409; the client therefore
  // confirms by reading the object back rather than trusting the status code.
  for (const status of [409, 400]) {
    const {fetcher} = recorder((_url, init) => (init.method === 'GET' ? new Response(new Uint8Array([1, 2]), {status: 200}) : new Response('', {status})));
    assert.equal(await new ObjectStore(config, fetcher).put('ws-1', sha, new Uint8Array([1, 2]), 'text/plain'), `ws-1/${sha}`);
  }
});

test('a rejected write with no stored object is still an error', async () => {
  const {fetcher} = recorder((_url, init) => (init.method === 'GET' ? new Response('', {status: 404}) : new Response('', {status: 400})));
  await assert.rejects(() => new ObjectStore(config, fetcher).put('ws-1', sha, new Uint8Array(), 'text/plain'), /OBJECT_STORE_PUT_FAILED 400/);
});

test('a write that cannot be confirmed is an error, not a silent success', async () => {
  // The write failed and the read-back also failed, so there is no way to know the object is there.
  const {fetcher} = recorder((_url, init) => (init.method === 'GET' ? new Response('', {status: 503}) : new Response('nope', {status: 500})));
  await assert.rejects(() => new ObjectStore(config, fetcher).put('ws-1', sha, new Uint8Array(), 'text/plain'), /OBJECT_STORE_GET_FAILED 503/);
});

test('get returns bytes, distinguishes absent from broken, and sends the key in a header only', async () => {
  const present = recorder(() => new Response(new Uint8Array([9, 8]), {status: 200}));
  const bytes = await new ObjectStore(config, present.fetcher).get('ws-1', sha);
  assert.deepEqual([...(bytes ?? [])], [9, 8]);
  assert.equal((present.calls[0].init.headers as Record<string, string>).Authorization, 'Bearer service-key');

  const absent = recorder(() => new Response('', {status: 404}));
  assert.equal(await new ObjectStore(config, absent.fetcher).get('ws-1', sha), null);

  const broken = recorder(() => new Response('', {status: 503}));
  await assert.rejects(() => new ObjectStore(config, broken.fetcher).get('ws-1', sha), /OBJECT_STORE_GET_FAILED 503/);
});

import {S3ObjectStore,createObjectStore,validateObjectStorage} from '../src/storage/object-store.ts';
const s3 = {provider:'s3' as const,endpoint:'http://127.0.0.1:9000',region:'us-east-1',bucket:'originals',accessKeyId:'access',secretAccessKey:'secret'};
const fakeClient = (handler:(command:any)=>Promise<any>) => ({send:handler} as never);
const getBody = (bytes:Uint8Array) => ({transformToByteArray:async()=>bytes});

test('the S3 backend keeps the same content-addressed key layout', () => {
  const store = new S3ObjectStore(s3,fakeClient(async()=>{throw Error('unused');}));
  assert.equal(store.key('ws-1', sha), `ws-1/${sha}`);
  assert.throws(() => store.key('ws/1', sha), /INVALID_WORKSPACE_ID/);
  assert.throws(() => store.key('ws-1', 'nope'), /INVALID_CONTENT_HASH/);
});

test('S3 configuration is validated before the client is built', () => {
  for(const bad of [
    {...s3,endpoint:'ftp://x'},{...s3,endpoint:'http://user:pass@127.0.0.1:9000'},{...s3,bucket:'bad bucket'},
    {...s3,accessKeyId:''},{...s3,secretAccessKey:''},{...s3,region:''},{...s3,extra:'x'},
  ]) assert.throws(()=>validateObjectStorage(bad),/Private object storage configuration invalid/);
  assert.doesNotThrow(()=>validateObjectStorage(s3));
  assert.doesNotThrow(()=>validateObjectStorage({origin:'https://storage.example.test',serviceKey:'key',bucket:'originals'}));
});

test('S3 put writes the bucket and key, and a rejected write is confirmed by reading back', async () => {
  const writes:any[]=[];
  const store = new S3ObjectStore(s3,fakeClient(async command=>{
    if(command.constructor.name==='PutObjectCommand'){writes.push(command.input);if(writes.length===1)throw Error('exists');return {};}
    return {Body:getBody(new Uint8Array([1,2]))};
  }));
  // First write "fails" because the object exists with the same length; the client confirms by GET.
  assert.equal(await store.put('ws-1',sha,new Uint8Array([1,2]),'text/plain'),`ws-1/${sha}`);
  assert.deepEqual(writes[0],{Bucket:'originals',Key:`ws-1/${sha}`,Body:new Uint8Array([1,2]),ContentType:'text/plain'});
});

test('S3 put rejects when the existing object differs or cannot be read', async () => {
  const conflict = new S3ObjectStore(s3,fakeClient(async command=>{
    if(command.constructor.name==='PutObjectCommand')throw Error('exists');
    return {Body:getBody(new Uint8Array([1,2,3]))};
  }));
  await assert.rejects(()=>conflict.put('ws-1',sha,new Uint8Array([1,2]),'text/plain'),/OBJECT_STORE_CONFLICT/);
  const absent = new S3ObjectStore(s3,fakeClient(async command=>{
    if(command.constructor.name==='PutObjectCommand')throw Error('denied');
    const error:any=Error('missing');error.name='NoSuchKey';throw error;
  }));
  await assert.rejects(()=>absent.put('ws-1',sha,new Uint8Array([1,2]),'text/plain'),/OBJECT_STORE_PUT_FAILED/);
});

test('S3 get distinguishes absent from broken', async () => {
  const absent = new S3ObjectStore(s3,fakeClient(async()=>{const error:any=Error('missing');error.name='NoSuchKey';throw error;}));
  assert.equal(await absent.get('ws-1',sha),null);
  const notFoundStatus = new S3ObjectStore(s3,fakeClient(async()=>{const error:any=Error('missing');error.$metadata={httpStatusCode:404};throw error;}));
  assert.equal(await notFoundStatus.get('ws-1',sha),null);
  const broken = new S3ObjectStore(s3,fakeClient(async()=>{throw Error('503');}));
  await assert.rejects(()=>broken.get('ws-1',sha),/OBJECT_STORE_GET_FAILED/);
});

test('the factory selects the backend by provider and defaults to Supabase', () => {
  assert.ok(createObjectStore(s3) instanceof S3ObjectStore);
  assert.ok(createObjectStore({origin:'https://storage.example.test',serviceKey:'key',bucket:'originals'}) instanceof ObjectStore);
});
