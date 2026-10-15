export function resolveObjectSelection(objects: readonly { id: string }[], current: string): string {
  return objects.some(object => object.id === current) ? current : objects[0]?.id || '';
}
