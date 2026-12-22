// DSH 0.2.x exposed registered definitions through tools.schemas(scope).
// DSH 0.3.0-rc.4 moved model-facing schemas behind each executor root and
// exposes the pre-root registry view through tools.visible(scope). Host policy
// code needs the registered capabilities even when the PTC executor collapses
// them to run_code, so keep that distinction explicit here.
export function visibleToolDefinitions(tools, scope) {
  if (typeof tools?.schemas === 'function') return tools.schemas(scope);
  if (typeof tools?.visible === 'function') {
    return [...tools.visible(scope).values()].flatMap(candidate => (
      candidate && Array.isArray(candidate.definitions) ? candidate.definitions : [candidate]
    ));
  }
  if (typeof tools?.getAll === 'function') return tools.getAll(scope);
  throw new Error('Tool registry does not expose a supported registered-definition inventory');
}

export function visibleToolNames(tools, scope) {
  return visibleToolDefinitions(tools, scope).map(tool => tool.name);
}
