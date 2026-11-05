/**
 * Strict parser for the YAML subset used by ops/prometheus/*.yml.
 *
 * It intentionally supports only block mappings, block sequences, plain/single/double quoted
 * scalars and full-line comments. It rejects tabs, duplicate keys, unsupported escapes and
 * indentation that cannot form a block, so a malformed alert file fails the test instead of
 * being silently skipped. No production code imports this helper.
 */
interface Line {indent: number; content: string}

const KEY = /^([A-Za-z_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/;

function splitKey(content: string, line: number): {key: string; rest: string} {
  const match = KEY.exec(content);
  if (!match) throw new Error(`line ${line}: expected "key: value", saw "${content}"`);
  return {key: match[1]!, rest: (match[2] ?? '').trim()};
}

function looksLikeKey(content: string): boolean { return KEY.test(content); }

function scalar(text: string, line: number): string {
  const value = text.trim();
  if (!value) throw new Error(`line ${line}: empty scalar`);
  if (value.startsWith("'")) {
    if (!value.endsWith("'") || value.length < 2) throw new Error(`line ${line}: unterminated single-quoted scalar`);
    return value.slice(1, -1).replaceAll("''", "'");
  }
  if (value.startsWith('"')) {
    if (!value.endsWith('"') || value.length < 2) throw new Error(`line ${line}: unterminated double-quoted scalar`);
    return value.slice(1, -1).replace(/\\(["\\nt])/g, (_match, escape: string) =>
      escape === 'n' ? '\n' : escape === 't' ? '\t' : escape,
    );
  }
  if (/^[&*!|>%@`]/.test(value)) throw new Error(`line ${line}: unsupported YAML scalar form "${value}"`);
  return value;
}

function parseMapping(lines: Line[], start: number, indent: number): {value: Record<string, unknown>; next: number} {
  const value: Record<string, unknown> = {};
  let index = start;
  while (index < lines.length && lines[index]!.indent === indent && !lines[index]!.content.startsWith('-')) {
    const lineNumber = index + 1, line = lines[index]!;
    const {key, rest} = splitKey(line.content, lineNumber);
    if (Object.hasOwn(value, key)) throw new Error(`line ${lineNumber}: duplicate key "${key}"`);
    index++;
    if (rest) {
      value[key] = scalar(rest, lineNumber);
      continue;
    }
    if (index >= lines.length || lines[index]!.indent <= indent) throw new Error(`line ${lineNumber}: "${key}" has no nested block`);
    const nested = parseBlock(lines, index, lines[index]!.indent);
    value[key] = nested.value;
    index = nested.next;
  }
  return {value, next: index};
}

function parseSequence(lines: Line[], start: number, indent: number): {value: unknown[]; next: number} {
  const value: unknown[] = [];
  let index = start;
  while (index < lines.length && lines[index]!.indent === indent && lines[index]!.content.startsWith('-')) {
    const lineNumber = index + 1, line = lines[index]!, rest = line.content.slice(1).trimStart();
    index++;
    if (!rest) {
      if (index >= lines.length || lines[index]!.indent <= indent) throw new Error(`line ${lineNumber}: empty sequence item`);
      const nested = parseBlock(lines, index, lines[index]!.indent);
      value.push(nested.value);
      index = nested.next;
      continue;
    }
    if (!looksLikeKey(rest)) {
      value.push(scalar(rest, lineNumber));
      continue;
    }
    // A sequence item that opens a mapping: its keys sit two columns after the dash.
    const keyIndent = indent + 2, item: Record<string, unknown> = {};
    const first = splitKey(rest, lineNumber);
    if (first.rest) item[first.key] = scalar(first.rest, lineNumber);
    else {
      if (index >= lines.length || lines[index]!.indent <= keyIndent) throw new Error(`line ${lineNumber}: "${first.key}" has no nested block`);
      const nested = parseBlock(lines, index, lines[index]!.indent);
      item[first.key] = nested.value;
      index = nested.next;
    }
    if (index < lines.length && lines[index]!.indent === keyIndent && !lines[index]!.content.startsWith('-')) {
      const restOfItem = parseMapping(lines, index, keyIndent);
      for (const [key, entry] of Object.entries(restOfItem.value)) {
        if (Object.hasOwn(item, key)) throw new Error(`line ${lineNumber}: duplicate key "${key}" in sequence item`);
        item[key] = entry;
      }
      index = restOfItem.next;
    }
    value.push(item);
  }
  return {value, next: index};
}

function parseBlock(lines: Line[], start: number, indent: number): {value: unknown; next: number} {
  if (start >= lines.length) throw new Error('unexpected end of YAML');
  const line = lines[start]!;
  if (line.indent !== indent) throw new Error(`line ${start + 1}: expected indent ${indent}, saw ${line.indent}`);
  return line.content.startsWith('-')
    ? parseSequence(lines, start, indent)
    : parseMapping(lines, start, indent);
}

export function loadYaml(text: string): unknown {
  const lines: Line[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (/\t/.test(raw.slice(0, raw.length - raw.trimStart().length))) throw new Error(`line ${index + 1}: tab indentation is not supported`);
    const content = raw.trim();
    if (!content || content.startsWith('#')) return;
    lines.push({indent: raw.length - raw.trimStart().length, content});
  });
  if (!lines.length) throw new Error('empty YAML document');
  const parsed = parseBlock(lines, 0, lines[0]!.indent);
  if (parsed.next !== lines.length) throw new Error(`line ${parsed.next + 1}: unexpected content after the document root`);
  return parsed.value;
}
