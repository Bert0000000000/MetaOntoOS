const centerPanels = new Map([
  ['ontology', 'metaontoos-center-ONTO'],
  ['data', 'metaontoos-center-DATA'],
  ['ai', 'metaontoos-center-AI'],
  ['application', 'metaontoos-center-APP'],
  ['apps', 'metaontoos-center-APP'],
  ['shared', 'metaontoos-center-SHARED'],
]);

const panelPattern = /^metaontoos-center-(ONTO|DATA|AI|APP|SHARED)$/;

export function panelForWorkbenchPath(pathname) {
  const match = /^\/workbench\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? centerPanels.get(match[1]) ?? null : null;
}

export function panelFromWorkbenchSearch(search) {
  const value = new URLSearchParams(search).get('panel');
  return value && panelPattern.test(value) ? value : null;
}
