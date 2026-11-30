const centerPanels = new Map([
  ['ontology', 'metaontoos-center-ONTO'],
  ['data', 'metaontoos-center-DATA'],
  ['ai', 'metaontoos-center-AI'],
  ['application', 'metaontoos-center-APP'],
  ['apps', 'metaontoos-center-APP'],
  ['shared', 'metaontoos-center-SHARED'],
]);

const HOME_PANEL = 'metaontoos-home';
const panelPattern = /^(?:metaontoos-center-(?:ONTO|DATA|AI|APP|SHARED)|metaontoos-home)$/;
const aiAreaPattern = /^(employees|knowledge|connections|tasks)$/;

export function panelForWorkbenchPath(pathname) {
  const match = /^\/workbench\/([^/]+)(?:\/|$)/.exec(pathname);
  return match ? centerPanels.get(match[1]) ?? null : null;
}

export function aiAreaForWorkbenchPath(pathname) {
  const match = /^\/workbench\/ai\/(employees|knowledge|connections|tasks)(?:\/|$)/.exec(pathname);
  return match ? match[1] : null;
}

export function panelFromWorkbenchSearch(search) {
  const value = new URLSearchParams(search).get('panel');
  return value && panelPattern.test(value) ? value : null;
}

export function aiAreaFromWorkbenchSearch(search) {
  const value = new URLSearchParams(search).get('area');
  return value && aiAreaPattern.test(value) ? value : null;
}
