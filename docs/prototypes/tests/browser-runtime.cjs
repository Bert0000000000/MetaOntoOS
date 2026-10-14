const { createRequire } = require('node:module');

// CI supplies a locked package; existing local checks can keep the bundled runtime.
const runtime = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE ||
  'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
module.exports = runtime('playwright');
