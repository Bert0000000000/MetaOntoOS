import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';

let runtime, dualInstallation = false;
try {
  const require = createRequire(new URL('../.local/package.json', import.meta.url));
  // aud-dsh-10: anchor the second installation on the declared @deepseek-ai/dsh package instead of
  // resolving test-only runtime plugins from the workbench package.json root.
  const installedRequire = createRequire(createRequire(new URL('../package.json', import.meta.url)).resolve('@deepseek-ai/dsh/package.json'));
  dualInstallation = require.resolve('@deepseek-ai/dsh-scope') !== installedRequire.resolve('@deepseek-ai/dsh-scope');
  const load = name => import(pathToFileURL(require.resolve(`@deepseek-ai/${name}`)).href);
  const modules = await Promise.all([
    'cordis', 'dsh-scope', 'dsh-agent', 'dsh-session', 'dsh-system-prompt',
    'dsh-tools', 'dsh-llm', 'dsh-session-projection', 'dsh-agent-loop',
    'dsh-subagent', 'dsh-working-directory', 'dsh-session-persistence-jsonl',
    'dsh-agent-team', 'dsh-fs-local', 'dsh-client-modules', 'dsh-session-query',
    'dsh-session-data-persisted', 'dsh-session-store',
  ].map(load));
  const toolExecutorPlugin = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-registry-native')).href);
  const subagentControlPlugin = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-subagent-control')).href);
  const ptcExecutorPlugin = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-registry-ptc')).href);
  // 0.2.3 SubagentRuntime.listDescendants resolves the session tree through the
  // optional `sessionQuery` service; direct controls fail without it.
  const SessionQuery = modules[15].default;
  runtime = Object.assign({}, ...modules, {
    JsonlSessionPersistence: modules[11].default ?? modules[11], LocalFs: modules[13].default,
    // rc.4 requires the persisted session-data provider behind the projection registry.
    SessionData: modules[16].default,
    SessionStore: modules[17].default,
    toolExecutorPlugin, subagentControlPlugin, ptcExecutorPlugin, SessionQuery,
  });
} catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

const flags = overrides => ({
  plan: true, goal: true, subagents: true, agentTeams: false, mcp: true,
  webSearch: true, webFetch: true, fileEditing: true, shell: true,
  backgroundJobs: true, sessionLog: false, ...overrides,
});

async function fixture(t, { teams = true, engine = runtime, moduleRequire = createRequire(new URL('../.local/package.json', import.meta.url)) } = {}) {
  const runtime = engine;
  const policy = await import('../host/feature-policy/index.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'metaontoos-dsh-policy-'));
  const ctx = new runtime.Context();
  t.after(async () => { await ctx.fiber.dispose(); await rm(directory, { recursive: true, force: true }); });
  ctx.baseUrl = pathToFileURL(moduleRequire.resolve('@deepseek-ai/dsh/package.json')).href;
  const { Loader } = await import(pathToFileURL(moduleRequire.resolve('@deepseek-ai/cordis-plugin-loader')).href);
  await ctx.plugin(Loader, { baseUrl: ctx.baseUrl });
  // DSH rc.4: ProjectionRegistry injects sessionData, which is provided by the persisted
  // session-data plugin over the JSONL persistence backend. Mount providers in dependency order.
  for (const plugin of [runtime.SessionStore, runtime.LocalFs, runtime.LlmRuntime]) {
    assert.ok(plugin, 'pinned runtime exports each fixture service');
    const fiber = await ctx.plugin(plugin);
    assert.equal(fiber.state, 2, plugin.name);
  }
  await ctx.plugin(runtime.JsonlSessionPersistence, { root: directory });
  for (const plugin of [runtime.SessionData, runtime.SessionProjectionRegistry, runtime.AgentRegistry,
    runtime.SystemPrompt, runtime.ToolRuntime, runtime.toolExecutorPlugin,
    runtime.WorkingDirectoryService, runtime.SessionQuery, runtime.SubagentRuntime]) {
    assert.ok(plugin, 'pinned runtime exports each fixture service');
    const fiber = await ctx.plugin(plugin);
    assert.equal(fiber.state, 2, plugin.name);
  }
  await ctx.plugin(runtime.AgentLoop);
  // 0.2.3 moved the direct Agent controls (list_agents/send_message/wait_agent/
  // interrupt_agent) into their own plugin; Team policy only masks what exists.
  await ctx.plugin(runtime.subagentControlPlugin);
  if (teams) await ctx.plugin(runtime.TeamService);
  let id = 0;
  const executions = [];
  const tool = (scope, name, parameters = { command: { type: 'string' } }) => scope.plugin({ inject: ['tools'], apply: ctx => ctx.tools.register(runtime.defineTool({
    name, description: `Fixture ${name}`, parameters,
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute() { executions.push(name); return `${name}:executed`; },
  })) });
  const preset = async (config, toolNames = []) => {
    const key = {};
    let scope;
    await ctx.plugin({ inject: ['agents', 'tools', 'systemPrompt'], apply: ctx => { scope = runtime.createScope(ctx, key); } });
    for (const name of toolNames) await tool(scope.ctx, name);
    const fiber = config ? await scope.ctx.plugin(policy, config) : undefined;
    if (fiber) assert.equal(fiber.state, 2, 'policy plugin is active');
    return { ...scope, key, fiber };
  };
  const handles = new WeakMap();
  const bindings = new WeakMap();
  const agent = async preset => {
    const handle = await ctx.agents.create({
      sessionId: `policy-fixture-${++id}`,
      setup(_agentCtx, agent) { bindings.set(agent, runtime.bindScopeParent(agent, preset.key)); },
    });
    handles.set(handle.agent, handle);
    return handle.agent;
  };
  const execute = async (agent, name, args = {}) => {
    const batch = await ctx.tools.execute({
      agent, calls: [{ id: `policy-call-${++id}`, name, arguments: JSON.stringify(args) }],
      signal: new AbortController().signal,
    });
    return batch.results[0].result;
  };
  const rebind = (agent, preset) => bindings.get(agent).rebind(preset.key);
  const selected = agent => { ctx.emit('tools/change'); ctx.emit('agent-preset/selected', agent.id, 'fixture-preset'); };
  const select = (agent, preset) => { rebind(agent, preset); selected(agent); };
  return { ctx, policy, preset, agent, tool, execute, executions, rebind, selected, select, disposeAgent: agent => handles.get(agent).dispose() };
}

const settleSelection = () => new Promise(setImmediate);

const requireDualRuntime = process.env.METAONTOOS_DSH_REQUIRE_DUAL_RUNTIME === 'true';
test('policy shares the active host Loader scope when two physical dsh installations coexist', {
  skip: !requireDualRuntime && (!runtime || !dualInstallation) ? 'Requires the setup-installed isolated runtime; CI enforces this after setup.' : false,
}, async t => {
  assert.ok(runtime, 'install the official isolated runtime before its required verification');
  const require = createRequire(createRequire(new URL('../package.json', import.meta.url)).resolve('@deepseek-ai/dsh/package.json'));
  const names = ['cordis', 'dsh-scope', 'dsh-agent', 'dsh-session', 'dsh-system-prompt',
    'dsh-tools', 'dsh-llm', 'dsh-session-projection', 'dsh-agent-loop',
    'dsh-subagent', 'dsh-working-directory', 'dsh-session-persistence-jsonl',
    'dsh-agent-team', 'dsh-fs-local', 'dsh-client-modules', 'dsh-session-query', 'dsh-session-data-persisted', 'dsh-session-store'];
  const modules = await Promise.all(names.map(name => import(pathToFileURL(require.resolve('@deepseek-ai/' + name)).href)));
  const engineExtras = {
    SessionData: (await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-session-data-persisted')).href)).default,
    toolExecutorPlugin: await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-registry-native')).href),
    subagentControlPlugin: await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-subagent-control')).href),
    ptcExecutorPlugin: await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-registry-ptc')).href),
    SessionQuery: (await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-session-query')).href)).default,
  };
  const engine = Object.assign({}, ...modules, { JsonlSessionPersistence: modules[11].default ?? modules[11], LocalFs: modules[13].default, ...engineExtras });
  assert.notEqual(engine.scopeOf, runtime.scopeOf, 'fixture uses two real, independent scope namespaces');
  const f = await fixture(t, { engine, moduleRequire: require });
  assert.equal(typeof f.ctx.get('loader')?.import, 'function');
  assert.equal((await f.ctx.get('loader').import('@deepseek-ai/dsh-scope', () => [])).scopeOf, engine.scopeOf);
  const preset = await f.preset({ version: 2, flags: flags({ fileEditing: false, agentTeams: true, subagents: false }), teamEligible: true }, ['read', 'write']);
  const agent = await f.agent(preset);
  assert.ok(f.ctx.tools.get('read', agent));
  assert.equal(f.ctx.tools.get('write', agent), undefined);
  assert.equal((await f.execute(agent, 'write')).isError, true);
  assert.equal(f.policy.inspectPolicy(agent).version, 2);
  assert.equal((await f.execute(agent, 'list_agents')).isError, false);
  assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'team_task_create').length, 1);
  assert.equal((await f.ctx.systemPrompt.assemble({ scope: agent })).sections.filter(section => section.name === 'team:policy').length, 1);
});

test('selected native Team bundle and managed presets create real Agents without duplicate team policy or tools', { skip: !runtime }, async t => {
  const require = createRequire(new URL('../.local/package.json', import.meta.url));
  const { composeEntries } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')).href);
  const { parseEntryYaml } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis-plugin-include')).href);
  const { dshRuntimePatch = () => '' } = await import('../src/dsh-runtime-patch.mjs').catch(() => ({}));
  const layers = await Promise.all(['dsh-base', 'dsh-web-app'].map(async name =>
    parseEntryYaml(await readFile(resolve(dirname(require.resolve('@deepseek-ai/' + name)), '../cordis.patch.yml'), 'utf8'))));
  const tree = composeEntries([...layers, parseEntryYaml(dshRuntimePatch()) ?? []]);
  const f = await fixture(t);
  if (tree.find(row => row.id === 'tool-agent-team')?.disabled !== true) {
    await f.ctx.plugin(await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-agent-team')).href));
  }
  const team = await f.preset({ version: 2, flags: flags({ agentTeams: true, subagents: false }), teamEligible: true });
  for (let i = 0; i < 2; i++) {
    const agent = await f.agent(team);
    assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'team_task_create').length, 1);
    assert.equal((await f.execute(agent, 'list_agents')).isError, false);
    const prompt = await f.ctx.systemPrompt.assemble({ scope: agent });
    assert.equal(prompt.sections.filter(section => section.name === 'team:policy').length, 1);
  }
  assert.equal(tree.find(row => row.id === 'tool-agent-team').disabled, true);
  for (const id of ['agent-team', 'ui-agent-team']) assert.notEqual(tree.find(row => row.id === id).disabled, true);
});

test('file restrictions target new actual Agents while retaining preset reads and old generation writes', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const before = await f.preset(null, ['read', 'read_image', 'write', 'edit']);
  const oldAgent = await f.agent(before);
  const after = await f.preset({ flags: flags({ fileEditing: false }), teamEligible: true }, ['read', 'read_image', 'write', 'edit']);
  const newAgent = await f.agent(after);
  assert.equal(f.ctx.tools.get('write', newAgent), undefined);
  assert.equal(f.ctx.tools.get('edit', newAgent), undefined);
  assert.ok(f.ctx.tools.get('write', after.key), 'policy must not mask the preset itself');
  assert.ok(f.ctx.tools.get('write', oldAgent));
  assert.equal((await f.execute(oldAgent, 'write')).isError, false);
  assert.equal((await f.execute(newAgent, 'read')).isError, false);
  assert.equal((await f.execute(newAgent, 'read_image')).isError, false);
  assert.equal((await f.execute(newAgent, 'write')).isError, true);
  // 0.2.3 mounts the direct Agent controls globally (@deepseek-ai/dsh-tool-subagent-control);
  // with `subagents: true` and Team mode off they remain allowed for this preset.
  assert.deepEqual(f.ctx.tools.getAll(newAgent).map(tool => tool.name).sort(),
    ['interrupt_agent', 'list_agents', 'read', 'read_image', 'send_message', 'wait_agent']);
});

test('Shell off masks inherited optional terminals per preset generation, including late tools and local execution', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  const names = ['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list'];
  for (const name of names.slice(0, 4)) await f.tool(f.ctx, name);
  const on = await f.preset({ version: 1, flags: flags({ shell: true }) });
  const oldAgent = await f.agent(on);
  const off = await f.preset({ version: 2, flags: flags({ shell: false }) });
  for (const name of names.slice(4)) await f.tool(f.ctx, name);
  await settleSelection();
  const newAgent = await f.agent(off);
  for (const name of names) {
    assert.equal(f.ctx.tools.get(name, off.key), undefined, name + ' hidden from preset readback');
    assert.equal(f.ctx.tools.get(name, newAgent), undefined, name + ' hidden from new Agent');
    assert.equal((await f.execute(newAgent, name)).isError, true);
    assert.equal((await f.execute(oldAgent, name)).isError, false, name + ' retained by old generation');
  }
  await f.tool(newAgent.ctx, 'terminal_send');
  assert.match((await f.execute(newAgent, 'terminal_send')).error.message, /HuntianOS published policy/);
  const restored = await f.preset({ version: 3, flags: flags({ shell: true }) });
  assert.equal((await f.execute(await f.agent(restored), 'terminal_send')).isError, false);
  assert.equal((await f.execute(newAgent, 'terminal_send')).isError, true);
  const local = await f.preset({ flags: flags({ shell: false }) }, ['terminal_open']);
  assert.match((await f.execute(await f.agent(local), 'terminal_open')).error.message, /HuntianOS published policy/);
});

test('background off rejects optional terminal background sends while preserving foreground and older Agents', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  await f.tool(f.ctx, 'terminal_send', { run_in_background: { type: 'boolean' } });
  const on = await f.preset({ flags: flags({ backgroundJobs: true }) });
  const oldAgent = await f.agent(on);
  const off = await f.preset({ flags: flags({ backgroundJobs: false }) });
  const newAgent = await f.agent(off);
  assert.equal((await f.execute(newAgent, 'terminal_send')).isError, false);
  assert.equal((await f.execute(oldAgent, 'terminal_send', { run_in_background: true })).isError, false);
  const blocked = await f.execute(newAgent, 'terminal_send', { run_in_background: true });
  assert.equal(blocked.isError, true);
  assert.match(blocked.error.message, /HuntianOS published policy/);
  assert.equal(f.executions.length, 2, 'denied sends never reach the terminal implementation');
});

test('monotonic guard denies new local writes, late MCP tools and editor mutations after an allow listener', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const preset = await f.preset({ flags: flags({ fileEditing: false, mcp: false }), teamEligible: true }, ['read', 'write', 'str_replace_editor', 'mcp__existing__read', 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']);
  const agent = await f.agent(preset);
  agent.ctx.on('tools/pre-execute', () => ({ kind: 'allow' }));
  await f.tool(agent.ctx, 'write');
  await f.tool(agent.ctx, 'mcp__late__mutate');
  assert.ok(f.ctx.tools.get('mcp__late__mutate', agent), 'own-layer tools stay visible by the official restriction contract');
  for (const name of ['mcp__existing__read', 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']) {
    assert.equal(f.ctx.tools.get(name, agent), undefined);
  }
  for (const [name, args] of [['write', {}], ['mcp__late__mutate', {}], ['str_replace_editor', { command: 'str_replace' }], ['str_replace_editor', {}]]) {
    const result = await f.execute(agent, name, args);
    assert.equal(result.isError, true, name);
    assert.match(result.error?.message ?? '', /HuntianOS published policy/, JSON.stringify(result));
  }
  assert.equal((await f.execute(agent, 'str_replace_editor', { command: 'view' })).isError, false);
  assert.equal((await f.execute(agent, 'read')).isError, false);
  assert.deepEqual(f.executions, ['str_replace_editor', 'read']);
});

test('official Team plugin installs once per eligible new Agent without startup scans of old or unrelated Agents', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const oldPreset = await f.preset(null);
  const oldAgent = await f.agent(oldPreset);
  const config = { version: 7, flags: flags({ agentTeams: true, subagents: false }), teamEligible: true, baseline: { leaf: { disabled: false } } };
  const first = await f.preset(config);
  const firstAgent = await f.agent(first);
  const second = await f.preset(config);
  const secondAgent = await f.agent(second);
  const minimal = await f.preset({ ...config, teamEligible: false });
  const minimalAgent = await f.agent(minimal);
  const unrelatedAgent = await f.agent(oldPreset);
  assert.equal(f.ctx.tools.get('team_task_create', oldAgent), undefined);
  assert.equal(f.ctx.tools.get('team_task_create', unrelatedAgent), undefined);
  assert.equal(f.ctx.tools.get('team_task_create', minimalAgent), undefined);
  for (const agent of [firstAgent, secondAgent]) {
    assert.ok(f.ctx.tools.get('team_task_create', agent));
    assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'list_agents').length, 1);
    const result = await f.execute(agent, 'list_agents');
    assert.equal(result.isError, false, result.error?.message ?? JSON.stringify(result));
    assert.equal(result.value.agents[0].name, 'lead');
    const prompt = await f.ctx.systemPrompt.assemble({ scope: agent });
    assert.equal(prompt.sections.filter(section => section.name === 'team:policy').length, 1);
  }
  await first.fiber.dispose();
  assert.equal(f.ctx.tools.get('team_task_create', firstAgent), undefined);
  assert.ok(f.ctx.tools.get('team_task_create', secondAgent));
});

test('restored flags affect a new generation, keep old guards, and expose detached exact-version evidence', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const baseline = { shell: { disabled: { __raw__: 'existing platform expression' } } };
  const restrictive = await f.preset({ version: 8, flags: flags({ fileEditing: false, mcp: false, subagents: false }), baseline }, ['write', 'mcp__data__query']);
  const oldAgent = await f.agent(restrictive);
  const restored = await f.preset({ version: 9, flags: flags({ fileEditing: true, mcp: true, subagents: true }) }, ['write', 'mcp__data__query']);
  const newAgent = await f.agent(restored);
  assert.equal((await f.execute(oldAgent, 'write')).isError, true);
  assert.equal((await f.execute(oldAgent, 'mcp__data__query')).isError, true);
  assert.equal((await f.execute(newAgent, 'write')).isError, false);
  assert.equal((await f.execute(newAgent, 'mcp__data__query')).isError, false);
  assert.deepEqual(restrictive.fiber.config.baseline, baseline);
  assert.equal(f.policy.inspectPolicy(oldAgent).version, 8);
  const evidence = f.policy.inspectPolicy(newAgent);
  assert.equal(evidence.version, 9);
  evidence.flags.mcp = false;
  assert.equal(f.policy.inspectPolicy(newAgent).flags.mcp, true);
  await f.disposeAgent(newAgent);
  assert.equal(f.policy.inspectPolicy(newAgent), null);
});

test('PTC Agents hide inherited write and MCP schemas while preserving their run_code transport', { skip: !runtime }, async t => {
  const f = await fixture(t);
  // 0.2.3 replaced ToolsService.presentAs with mountable tool executors:
  // @deepseek-ai/dsh-tool-executor-ptc exposes every visible tool only from
  // inside `run_code`, and renders the single `run_code` schema to the model.
  f.ctx.provide('ptcRuntime', { language: 'typescript', programFormat: 'function-body' });
  const preset = await f.preset({ flags: flags({ fileEditing: false, mcp: false }) }, ['read', 'write', 'mcp__data__query']);
  await preset.ctx.plugin(runtime.ptcExecutorPlugin);
  const agent = await f.agent(preset);
  const assembled = await f.ctx.systemPrompt.assemble({ scope: agent });
  assert.deepEqual(assembled.tools.map(schema => schema.name), ['run_code']);
  assert.equal(f.ctx.tools.get('write', agent), undefined);
  assert.equal(f.ctx.tools.get('mcp__data__query', agent), undefined);
  const denied = await f.execute(agent, 'read');
  assert.equal(denied.isError, true);
  assert.match(denied.error.message, /unknown tool "read"; tools you can call directly: run_code/);
});

test('ineligible and disabled Teams reject inherited Team-only tools while preserving allowed direct controls', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const preset = await f.preset({ flags: flags({ agentTeams: true, subagents: true }), teamEligible: false }, ['team_task_create', 'team_task_list', 'list_agents', 'send_message', 'subagent']);
  const agent = await f.agent(preset);
  assert.equal(f.ctx.tools.get('team_task_create', agent), undefined);
  assert.equal(f.ctx.tools.get('team_task_list', agent), undefined);
  assert.equal((await f.execute(agent, 'list_agents')).isError, false);
  assert.equal((await f.execute(agent, 'send_message')).isError, false);
  assert.equal((await f.execute(agent, 'subagent')).isError, false);
});

test('disabled direct delegation hides inherited controls and rejects later local registration', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const preset = await f.preset({ flags: flags({ subagents: false }) }, ['subagent', 'subagent_fork', 'workflow', 'list_agents', 'send_message', 'read']);
  const agent = await f.agent(preset);
  assert.deepEqual(f.ctx.tools.getAll(agent).map(tool => tool.name), ['read']);
  await f.tool(agent.ctx, 'subagent');
  assert.equal((await f.execute(agent, 'subagent')).isError, true);
  assert.deepEqual(f.executions, []);
});

test('disabled Teams need no TeamService for active policy, write filtering or dynamic MCP guards', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  assert.equal(f.ctx.get('agentTeams'), undefined);
  const preset = await f.preset({ flags: flags({ agentTeams: false, fileEditing: false, mcp: false }) }, ['read', 'write', 'mcp__known__read']);
  assert.equal(preset.fiber.state, 2);
  const agent = await f.agent(preset);
  assert.equal(f.ctx.tools.get('write', agent), undefined);
  assert.equal(f.ctx.tools.get('mcp__known__read', agent), undefined);
  await f.tool(agent.ctx, 'mcp__late__read');
  assert.equal((await f.execute(agent, 'mcp__late__read')).isError, true);
  assert.equal((await f.execute(agent, 'read')).isError, false);
  assert.deepEqual(f.executions, ['read']);
});

test('eligible enabled Teams fail visibly when the official Team manager is absent', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  await assert.rejects(f.preset({ flags: flags({ agentTeams: true }), teamEligible: true }), /Team.*requires.*agentTeams/);
});

test('late inherited write and MCP tools become hidden only for denied Agents and stay hidden after re-registration', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  const allowed = await f.preset({ version: 1, flags: flags({ fileEditing: true, mcp: true }) }, ['read']);
  const oldAgent = await f.agent(allowed);
  const denied = await f.preset({ version: 2, flags: flags({ fileEditing: false, mcp: false }) }, ['read']);
  const newAgent = await f.agent(denied);
  const mcp = await f.tool(f.ctx, 'mcp__late_global__read');
  const write = await f.tool(f.ctx, 'write');
  await new Promise(queueMicrotask);
  for (const name of ['mcp__late_global__read', 'write']) {
    assert.equal(f.ctx.tools.get(name, newAgent), undefined);
    assert.equal(f.ctx.tools.getAll(newAgent).some(tool => tool.name === name), false);
    assert.ok(f.ctx.tools.get(name, oldAgent));
    assert.equal((await f.execute(oldAgent, name)).isError, false);
    assert.equal((await f.execute(newAgent, name)).isError, true);
  }
  assert.deepEqual(f.policy.inspectPolicy(newAgent).restrictedNames.sort(), ['mcp__late_global__read', 'write']);
  await mcp.dispose();
  await write.dispose();
  await f.tool(f.ctx, 'mcp__late_global__read');
  await f.tool(f.ctx, 'write');
  await new Promise(queueMicrotask);
  assert.equal(f.ctx.tools.get('mcp__late_global__read', newAgent), undefined);
  assert.equal(f.ctx.tools.get('write', newAgent), undefined);
  assert.equal((await f.execute(oldAgent, 'mcp__late_global__read')).isError, false);
  assert.deepEqual(f.policy.inspectPolicy(newAgent).restrictedNames.sort(), ['mcp__late_global__read', 'write']);
  await f.disposeAgent(newAgent);
  await f.tool(f.ctx, 'mcp__after_disposal__read');
  await new Promise(queueMicrotask);
  assert.equal(f.policy.inspectPolicy(newAgent), null);
});

test('blank Agent Team preset rebind removes only its Team tools and supports rapid return without duplicates', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const standard = await f.preset({ version: 3, flags: flags({ agentTeams: true, subagents: false }), teamEligible: true });
  const minimal = await f.preset({ version: 4, flags: flags({ agentTeams: true, subagents: false }), teamEligible: false });
  const agent = await f.agent(standard);
  const other = await f.agent(standard);
  assert.equal((await f.execute(agent, 'list_agents')).isError, false);
  f.rebind(agent, minimal);
  assert.equal((await f.execute(agent, 'list_agents')).isError, true, 'current preset guard denies stale own-layer Team tools before selection notification');
  f.selected(agent);
  await settleSelection();
  assert.equal(f.ctx.tools.get('team_task_create', agent), undefined);
  assert.equal(f.ctx.tools.get('list_agents', agent), undefined);
  assert.equal(f.policy.inspectPolicy(agent).version, 4);
  assert.ok(f.ctx.tools.get('team_task_create', other));
  assert.equal((await f.execute(other, 'list_agents')).isError, false);
  f.select(agent, standard);
  f.select(agent, minimal);
  await settleSelection();
  assert.equal(f.ctx.tools.get('team_task_create', agent), undefined, 'selection cancels a pending per-Agent Team owner');
  assert.equal(f.policy.inspectPolicy(agent).version, 4);
  f.select(agent, standard);
  await settleSelection();
  assert.equal((await f.execute(agent, 'list_agents')).isError, false);
  for (let i = 0; i < 3; i++) { f.select(agent, minimal); f.select(agent, standard); }
  await settleSelection();
  assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'team_task_create').length, 1);
  const prompt = await f.ctx.systemPrompt.assemble({ scope: agent });
  assert.equal(prompt.sections.filter(section => section.name === 'team:policy').length, 1);
  assert.equal((await f.execute(agent, 'list_agents')).isError, false);
  assert.equal(f.policy.inspectPolicy(agent).version, 3);
  assert.equal(f.policy.inspectPolicy(other).version, 3);
});

test('switching Team to direct controls denies stale Team methods until their Agent-owned layer is gone', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const team = await f.preset({ version: 5, flags: flags({ agentTeams: true, subagents: false }), teamEligible: true });
  const direct = await f.preset({ version: 6, flags: flags({ agentTeams: false, subagents: true }), teamEligible: true }, ['list_agents', 'send_message']);
  const agent = await f.agent(team);
  f.rebind(agent, direct);
  assert.equal((await f.execute(agent, 'list_agents')).isError, true);
  f.selected(agent);
  await settleSelection();
  assert.equal(f.ctx.tools.get('team_task_create', agent), undefined);
  const listed = await f.execute(agent, 'list_agents');
  assert.equal(listed.isError, false);
  assert.equal(listed.value, 'list_agents:executed');
  assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'list_agents').length, 1);
});

test('Team generation selection works in either listener registration order and keeps the other generation Agent intact', { skip: !runtime }, async t => {
  const f = await fixture(t);
  const earlier = await f.preset({ version: 20, flags: flags({ agentTeams: true, subagents: false, fileEditing: false }), teamEligible: true }, ['read', 'write']);
  const later = await f.preset({ version: 21, flags: flags({ agentTeams: true, subagents: false, fileEditing: true }), teamEligible: true }, ['read', 'write']);
  const agent = await f.agent(later);
  const other = await f.agent(later);
  for (const target of [earlier, later, earlier]) {
    f.select(agent, target);
    await settleSelection();
    assert.equal(f.ctx.tools.getAll(agent).filter(tool => tool.name === 'team_task_create').length, 1);
    assert.equal((await f.execute(agent, 'list_agents')).isError, false);
    assert.equal(f.policy.inspectPolicy(agent).teamError, undefined);
  }
  assert.equal((await f.execute(agent, 'write')).isError, true);
  assert.equal((await f.execute(other, 'write')).isError, false);
  assert.equal(f.policy.inspectPolicy(other).version, 21);
});

test('blank Agent generation rebind moves off to on to off policies without altering an older peer', { skip: !runtime }, async t => {
  const f = await fixture(t, { teams: false });
  const off = await f.preset({ version: 10, flags: flags({ fileEditing: false, mcp: false }) }, ['read', 'write', 'mcp__switch__read']);
  const on = await f.preset({ version: 11, flags: flags({ fileEditing: true, mcp: true }) }, ['read', 'write', 'mcp__switch__read']);
  const agent = await f.agent(off);
  const other = await f.agent(off);
  f.select(agent, on);
  await settleSelection();
  assert.equal((await f.execute(agent, 'write')).isError, false);
  assert.equal((await f.execute(agent, 'mcp__switch__read')).isError, false);
  assert.equal(f.policy.inspectPolicy(agent).version, 11);
  await f.tool(agent.ctx, 'write');
  f.rebind(agent, off);
  assert.equal((await f.execute(agent, 'write')).isError, true, 'guard follows ancestry immediately before event cleanup');
  f.selected(agent);
  await settleSelection();
  assert.equal((await f.execute(agent, 'mcp__switch__read')).isError, true);
  assert.equal(f.policy.inspectPolicy(agent).version, 10);
  assert.equal((await f.execute(other, 'write')).isError, true);
  assert.equal(f.policy.inspectPolicy(other).version, 10);
});

test('official client discovery omits the standalone host-only policy package', { skip: !runtime }, async t => {
  const ctx = new runtime.Context();
  t.after(() => ctx.fiber.dispose());
  const entry = new URL('../host/feature-policy/index.mjs', import.meta.url).href;
  const rows = [{ options: { id: 'policy-fixture', name: entry }, fiber: { ctx: { fiber: { state: 0 } } }, disabled: false, parent: { tree: { ctx: { baseUrl: entry } } } }];
  ctx.provide('loader', { entries: () => rows.values() });
  await ctx.plugin(runtime.ClientModuleRegistry);
  assert.deepEqual(ctx.get('clientModules').graph().entries, []);
});
