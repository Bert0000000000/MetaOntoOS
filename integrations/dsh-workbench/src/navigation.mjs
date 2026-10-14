export const centers = Object.freeze([
  { id: 'ONTO', name: '本体中心', icon: 'ontology', page: 'objects' },
  { id: 'DATA', name: '数据中心', icon: 'data', page: 'DATA-01' },
  { id: 'AI', name: 'AI 中心', icon: 'ai', page: 'AI-05' },
  { id: 'APP', name: '应用中心', icon: 'app', page: 'APP-01' },
  { id: 'SHARED', name: '共享配置', icon: 'settings', page: 'SHARED-01' },
]);

export function prototypeUrl(centerId, prototypeFiles = typeof __METAONTOOS_PROTOTYPE_FILES__ === 'undefined' ? null : __METAONTOOS_PROTOTYPE_FILES__) {
  const center = centers.find(item => item.id === centerId);
  if (!center) throw new Error('Unknown MetaOntoOS center');
  // Client-only releases can retain an older immutable center snapshot.
  const dedicatedAi = center.id === 'AI' && (!prototypeFiles || prototypeFiles.includes('ai-center.html'));
  const file = dedicatedAi ? 'ai-center.html' : 'index.html';
  const page = center.id === 'AI' && !dedicatedAi ? 'AI-01' : center.page;
  return `/metaontoos/${file}?embed=dsh&center=${center.id}&page=${page}`;
}

/** A durable, credential-free browser context name for this exact page occurrence. */
export function frameName(sessionId, tabId) {
  for (const identity of [sessionId, tabId]) {
    if (typeof identity !== 'string' || identity.length === 0 || identity.length > 160) throw new Error('A stable Session and tab identity is required');
  }
  return `metaontoos:${encodeURIComponent(sessionId)}:${encodeURIComponent(tabId)}`;
}
