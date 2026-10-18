import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

const HOOKS = new Set([
  'useEffect', 'useState', 'useRef', 'useSyncExternalStore', 'useMemo', 'useCallback',
  'useLayoutEffect', 'useReducer', 'useContext', 'useTransition', 'useDeferredValue',
  'useId', 'useImperativeHandle', 'useDebugValue', 'useInsertionEffect',
]);

test('the client plugin apply function never calls React hooks outside a component', async () => {
  const source = await readFile(new URL('../src/client.tsx', import.meta.url), 'utf8');
  const file = ts.createSourceFile('client.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let apply;
  const find = node => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'apply') apply = node;
    ts.forEachChild(node, find);
  };
  find(file);
  assert.ok(apply, 'client apply function must exist');
  const violations = [];
  const walk = (node, insideFunction) => {
    if (node !== apply && ts.isFunctionLike(node)) insideFunction = true;
    if (ts.isCallExpression(node) && !insideFunction) {
      const name = ts.isIdentifier(node.expression) ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : undefined;
      if (HOOKS.has(name)) violations.push(name);
    }
    ts.forEachChild(node, child => walk(child, insideFunction));
  };
  walk(apply.body, false);
  assert.deepEqual(violations, [], 'hooks must run from a React component, not plugin activation');
});
