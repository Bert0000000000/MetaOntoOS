import { prototypeUrl } from './navigation.mjs';

async function waitForSession(ctx, sessionId) {
  await new Promise((resolve, reject) => {
    let dispose = () => {};
    const timer = setTimeout(() => { dispose(); reject(new Error('会话尚未就绪，请从左侧选择已创建的会话后重试。')); }, 10000);
    const check = () => { if (ctx.sidebarRight.mounted.getSnapshot() === sessionId) { clearTimeout(timer); dispose(); resolve(); } };
    dispose = ctx.sidebarRight.mounted.subscribe(check); check();
  });
  // The public mounted signal changes before React mints the Session seat.
  await new Promise(resolve => setTimeout(resolve, 100));
}

export async function openCenter(ctx, center, { create = false, sessionId } = {}) {
  prototypeUrl(center);
  if (sessionId && ctx.sidebarRight.mounted.getSnapshot() !== sessionId) {
    ctx.uiWorkspace.openSession(sessionId);
    await waitForSession(ctx, sessionId);
  }
  if (!ctx.sidebarRight.mounted.getSnapshot()) {
    if (!create) return { needsSession: true };
    const sessionId = await ctx.sessions.create();
    ctx.uiWorkspace.openSession(sessionId);
    await waitForSession(ctx, sessionId);
  }
  ctx.sidebarRight.openTab(`metaontoos-${center}`);
  return { opened: true };
}
