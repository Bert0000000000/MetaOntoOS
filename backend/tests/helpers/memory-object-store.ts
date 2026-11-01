import {ObjectStore} from '../../src/storage/object-store.ts';

/**
 * In-memory originals for tests. The bytea column is gone, so a repository without a store cannot
 * persist an upload; tests that never reach Supabase still need one. Returning the backing map lets
 * a test corrupt or restore an original without touching a database row.
 */
export function memoryObjectStore() {
  const memory = new Map<string, Uint8Array>();
  const store = new ObjectStore(
    {origin: 'https://store.test', serviceKey: 'test-key', bucket: 'originals'},
    (async (url: any, init: any) => {
      const key = String(url).split('/object/originals/')[1]!;
      if (init?.method === 'POST') {
        memory.set(key, new Uint8Array(init.body as unknown as Uint8Array));
        return new Response('', {status: 200});
      }
      const value = memory.get(key);
      return value ? new Response(value as unknown as BodyInit, {status: 200}) : new Response('', {status: 404});
    }) as any,
  );
  return {store, memory};
}
