'use strict';

function stamp(text, now = () => new Date().toISOString()) {
  return String(text)
    .split('\n')
    .map(line => (line.length ? `[${now()}] ${line}` : line))
    .join('\n');
}

function install(stream) {
  const write = stream.write.bind(stream);
  let pending = '';
  stream.write = (chunk, encoding, callback) => {
    if (typeof encoding === 'function') {
      callback = encoding;
      encoding = undefined;
    }
    const value = Buffer.isBuffer(chunk) ? chunk.toString(encoding || 'utf8') : String(chunk);
    const lines = (pending + value).split('\n');
    pending = lines.pop() || '';
    for (const line of lines) write(`${line.length ? `[${new Date().toISOString()}] ${line}` : ''}\n`);
    if (callback) callback();
    return true;
  };
  return () => {
    if (!pending) return;
    write(`[${new Date().toISOString()}] ${pending}\n`);
    pending = '';
  };
}

if (process.env.METAONTOOS_LOG_PREFIX === '1') {
  const flushOut = install(process.stdout);
  const flushErr = install(process.stderr);
  process.once('exit', () => {
    flushOut();
    flushErr();
  });
}

module.exports = { stamp };
