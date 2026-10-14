export const centers = Object.freeze([
  { id: 'ONTO', name: '本体中心', icon: 'ontology', page: 'objects' },
  { id: 'DATA', name: '数据中心', icon: 'data', page: 'DATA-01' },
  { id: 'AI', name: 'AI 中心', icon: 'ai', page: 'AI-01' },
  { id: 'APP', name: '应用中心', icon: 'app', page: 'APP-01' },
  { id: 'SHARED', name: '共享配置', icon: 'settings', page: 'SHARED-01' },
]);

export function prototypeUrl(centerId) {
  const center = centers.find(item => item.id === centerId);
  if (!center) throw new Error('Unknown MetaOntoOS center');
  return `/metaontoos/index.html?embed=dsh&center=${center.id}&page=${center.page}`;
}

/** A durable, credential-free browser context name for this exact page occurrence. */
export function frameName(sessionId, tabId) {
  for (const identity of [sessionId, tabId]) {
    if (typeof identity !== 'string' || identity.length === 0 || identity.length > 160) throw new Error('A stable Session and tab identity is required');
  }
  return `metaontoos:${encodeURIComponent(sessionId)}:${encodeURIComponent(tabId)}`;
}
