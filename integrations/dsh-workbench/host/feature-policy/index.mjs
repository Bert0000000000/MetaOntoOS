import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { visibleToolNames } from '../tool-inventory.mjs';

const localRequire = createRequire(new URL('../../.local/package.json', import.meta.url));
const sourceRequire = createRequire(import.meta.url);
const load = async name => {
  let entry;
  try { entry = localRequire.resolve(name); }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; entry = sourceRequire.resolve(name); }
  return import(pathToFileURL(entry).href);
};
const { default: z } = await load('@deepseek-ai/schemastery');

export const POLICY_ID = 'metaontoos-dsh-feature-policy';
export const name = POLICY_ID;
export const inject = ['loader', 'agents', 'tools', 'systemPrompt'];
export const Config = z.object({
  flags: z.object(Object.fromEntries([
    'plan', 'goal', 'subagents', 'agentTeams', 'mcp', 'webSearch', 'webFetch',
    'fileEditing', 'shell', 'backgroundJobs', 'sessionLog',
  ].map(key => [key, z.boolean().required()]))).required(),
  teamEligible: z.boolean().default(false),
  version: z.number().step(1).min(0),
  // Reconciler-owned restoration data: schema validation must retain it unchanged.
  baseline: z.any(),
});

const WRITE_TOOLS = new Set(['write', 'edit']);
const TERMINAL_TOOLS = new Set(['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list']);
const MCP_RESOURCE_TOOLS = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']);
const DIRECT_TOOLS = new Set(['subagent', 'subagent_fork', 'workflow', 'delegate', 'spawn_agent', 'fork_agent', 'list_subagent_models', 'list_agents', 'send_message', 'interrupt_agent', 'wait_agent']);
const TEAM_TOOLS = new Set(['spawn_teammate', 'list_agents', 'send_message', 'interrupt_agent', 'wait_agent', 'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update']);
const installedPolicies = new WeakMap();
const pendingTeamCleanup = new WeakMap();
const teamToolOwners = new WeakMap();

const isMcp = name => name.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(name);
const disabledName = (name, flags, teamEnabled) => {
  if (!flags.fileEditing && WRITE_TOOLS.has(name)) return true;
  if (!flags.shell && TERMINAL_TOOLS.has(name)) return true;
  if (!flags.mcp && isMcp(name)) return true;
  if (TEAM_TOOLS.has(name)) return !teamEnabled && (!DIRECT_TOOLS.has(name) || !flags.subagents);
  return DIRECT_TOOLS.has(name) && (!flags.subagents || teamEnabled);
};

/** Safe evidence from policy installation on an exact live Agent; never includes host config. */
export function inspectPolicy(agent) {
  const installed = installedPolicies.get(agent);
  return installed ? structuredClone(installed) : null;
}

export async function apply(ctx, config) {
  // A preset's scope keys belong to its active Host runtime. Resolving a
  // second physical dsh install creates different private scope symbols.
  const runtimeLoad = name => ctx.loader.import(name, () => []);
  const { scopeOf, scopeParentOf } = await runtimeLoad('@deepseek-ai/dsh-scope');
  const presetKey = scopeOf(ctx);
  if (presetKey === undefined) throw new Error('dsh feature policy must be installed inside an Agent preset scope');
  const flags = Object.freeze({ ...config.flags });
  const teamEnabled = flags.agentTeams && config.teamEligible;
  if (teamEnabled && !ctx.get('agentTeams')) throw new Error('Team policy requires the official agentTeams manager');
  const officialTeam = teamEnabled ? await runtimeLoad('@deepseek-ai/dsh-tool-agent-team') : null;
  let employeeTeam = null;
  if (teamEnabled) {
    const subagents = ctx.get('subagents');
    if (!subagents) throw new Error('Team policy requires the official subagent manager');
    if (process.env.METAONTOOS_BROKER_ORIGIN && process.env.METAONTOOS_BROKER_CAPABILITY) {
      const { createEmployeeTeamAdapter } = await import(new URL('../employee-team/adapter.mjs', import.meta.url));
      const { defineTool } = await runtimeLoad('@deepseek-ai/dsh-tools');
      employeeTeam = createEmployeeTeamAdapter({
        fetch: globalThis.fetch.bind(globalThis),
        origin: process.env.METAONTOOS_BROKER_ORIGIN,
        capability: process.env.METAONTOOS_BROKER_CAPABILITY,
        agentTeams: ctx.get('agentTeams'),
        subagents,
        defineTool,
        scopeParentOf,
      });
    }
  }
  const agents = ctx.agents;
  const installed = new Map();
  const maskedTerminals = new Set();
  let active = true, refreshScheduled = false, refreshing = false;
  // The optional native terminal bundle registers above all presets. Keep its
  // service and older generations alive; restrict inheritance in this preset.
  const refreshPresetTerminals = () => {
    if (flags.shell) return;
    const deny = visibleToolNames(ctx.tools, scopeParentOf(presetKey))
      .filter(name => TERMINAL_TOOLS.has(name) && !maskedTerminals.has(name));
    if (!deny.length) return;
    ctx.tools.restrict({ deny });
    for (const name of deny) maskedTerminals.add(name);
  };
  refreshPresetTerminals();
  // A blank native Web session can rebind the same Agent to another preset.
  // Guards belong to the preset layer so the current ancestry is authoritative
  // immediately, including while obsolete own-layer Team tools drain away.
  ctx.tools.guard(exec => {
    if ((!teamEnabled && TEAM_TOOLS.has(exec.name) && teamToolOwners.has(exec.agent)) || disabledName(exec.name, flags, teamEnabled)) {
      return `HuntianOS published policy disables ${exec.name}`;
    }
    if (!flags.fileEditing && exec.name === 'str_replace_editor' && exec.arguments?.command !== 'view') {
      return 'HuntianOS published policy disables file editing';
    }
    if (!flags.backgroundJobs && exec.name === 'terminal_send' && exec.arguments?.run_in_background === true) {
      return 'HuntianOS published policy disables background terminal sends';
    }
  });
  const owns = agent => scopeParentOf(agent) === presetKey;
  const release = agent => {
    const state = installed.get(agent);
    if (!state) return Promise.resolve();
    state.disposed = true;
    installed.delete(agent);
    if (installedPolicies.get(agent) === state.evidence) installedPolicies.delete(agent);
    const cleanup = state.disposers.reverse().map(dispose => dispose());
    if (state.teamFiber) cleanup.push(state.teamFiber.dispose());
    if (state.ready) cleanup.push(state.ready);
    const previous = pendingTeamCleanup.get(agent);
    if (previous) cleanup.push(previous);
    const pending = Promise.allSettled(cleanup).then(() => {
      if (teamToolOwners.get(agent) === state) teamToolOwners.delete(agent);
      if (pendingTeamCleanup.get(agent) === pending) pendingTeamCleanup.delete(agent);
    });
    pendingTeamCleanup.set(agent, pending);
    return pending;
  };
  const refreshMask = (agent, state) => {
    // schemas() enumerates end capabilities even under PTC; wire assembly owns
    // the run_code collapse. Parent-only enumeration excludes the Agent's own
    // registrations, which the public restriction contract exempts.
    const deny = visibleToolNames(agent.ctx.tools, scopeParentOf(agent))
      .filter(name => !state.names.has(name) && disabledName(name, flags, teamEnabled));
    if (!deny.length) return;
    state.disposers.push(agent.ctx.tools.restrict({ deny }));
    for (const name of deny) state.names.add(name);
    state.evidence.restrictedNames = [...state.names];
  };
  // Registry-subject change notifications are intentionally unfiltered. Batch
  // a burst into one pass; restrictions emit the same event, so suppress our
  // own recursive notifications and append each inherited denied name once.
  ctx.on('tools/change', () => {
    if (!active || refreshing || refreshScheduled) return;
    refreshScheduled = true;
    queueMicrotask(() => {
      refreshScheduled = false;
      if (!active) return;
      refreshing = true;
      try {
        try { refreshPresetTerminals(); }
        catch {
          ctx.logger.warn('MetaOntoOS inherited terminal visibility refresh failed; execution guards remain active');
        }
        for (const [agent, state] of installed) {
          if (!owns(agent)) { void release(agent); continue; }
          try { refreshMask(agent, state); delete state.evidence.visibilityError; }
          catch {
            state.evidence.visibilityError = 'Unable to refresh inherited tool visibility';
            ctx.logger.warn('MetaOntoOS inherited tool visibility refresh failed; execution guards remain active');
          }
        }
      } finally { refreshing = false; }
    });
  });
  const install = agent => {
    if (!active || !owns(agent)) return Promise.resolve();
    if (installed.has(agent)) return installed.get(agent).ready;
    const state = {
      disposers: [], names: new Set(), disposed: false, teamFiber: null, ready: null,
      evidence: { version: config.version ?? null, flags, teamEligible: config.teamEligible, teamEnabled, restrictedNames: [] },
    };
    try {
      refreshMask(agent, state);
      installed.set(agent, state);
      installedPolicies.set(agent, state.evidence);
      const previousCleanup = pendingTeamCleanup.get(agent);
      state.ready = teamEnabled ? (async () => {
        if (previousCleanup) await previousCleanup;
        if (state.disposed || !active || !owns(agent)) return;
        // rc.4 makes Team mode a per-Session selection that defaults to off.
        // A newly governed root inherits the published preset's Team choice;
        // an explicit Session selection (including an opt-out) is retained.
        const teams = ctx.get('agentTeams');
        const subagents = ctx.get('subagents');
        if (teams && subagents?.rootOf(agent) === agent && !teams.isEnabled(agent)
          && !agent.session.snapshotEvents().some(event => event.type === 'team/mode')) {
          await teams.setEnabled(agent, true);
        }
        if (state.disposed || !active || !owns(agent)) return;
        // The official implementation is unchanged. Its initialization scan
        // sees this exact live Agent only, under an Agent-owned plugin fiber.
        // Save the pending fiber before awaiting it so rapid select/dispose
        // can cancel its startup as well as already installed tools.
        const fiber = agent.ctx.plugin({
          inject: ['agents', 'agentTeams', 'tools', 'systemPrompt'],
          apply: async owner => {
            if (state.disposed) return;
            const scoped = owner.isolate('agents');
            await scoped.plugin({ apply: child => {
              if (!state.disposed) child.provide('agents', exactAgentRegistry(agents, agent));
            } });
            if (state.disposed) return;
            const toolsFiber = await scoped.plugin(officialTeam);
            if (!state.disposed && toolsFiber.state !== 2) throw new Error(`Official Team tool plugin did not activate (${toolsFiber.state})`);
          },
        });
        state.teamFiber = fiber;
        teamToolOwners.set(agent, state);
        try {
          await fiber;
          if (!state.disposed && fiber.state !== 2) throw new Error(`Agent Team owner did not activate (${fiber.state})`);
        } catch (error) { if (!state.disposed) throw error; }
        if (!state.disposed && employeeTeam) {
          let membership;
          try { membership = ctx.get('agentTeams')?.tryMembership(agent); } catch { membership = undefined; }
          if (membership?.role === 'lead') employeeTeam.installLead(agent);
        }
      })() : Promise.resolve();
      return state.ready;
    } catch (error) {
      for (const dispose of state.disposers.reverse()) dispose();
      throw error;
    }
  };
  ctx.on('agent/created', async ({ agent }) => {
    await install(agent);
    if (employeeTeam) await employeeTeam.applyMember(agent);
  });
  // The official registry emits this global notification after recompose and
  // the durable selected record. It does not publish a second agent/created.
  ctx.on('agent-preset/selected', sessionId => {
    const agent = agents.get(sessionId);
    if (!agent) return;
    if (!owns(agent)) { void release(agent); return; }
    void install(agent).catch(() => {
      const state = installed.get(agent);
      if (!state || state.disposed) return;
      state.evidence.teamError = 'Unable to initialize official Team tools for the selected preset';
      ctx.logger.warn('MetaOntoOS selected-preset Team initialization failed');
    });
  });
  ctx.on('agent/disposed', ({ agent }) => {
    employeeTeam?.finishLead(agent);
    employeeTeam?.disposeMember(agent);
    return release(agent);
  });
  if (employeeTeam) ctx.on('subagent/end', info => { employeeTeam.observeSubagent(info); });
  ctx.effect(() => async () => {
    active = false;
    employeeTeam?.dispose();
    await Promise.all([...installed.keys()].map(release));
  }, 'metaontoos.featurePolicy()');
}

/** Preserve the official registry API while limiting Team startup to one Agent. */
function exactAgentRegistry(agents, agent) {
  const exactList = () => [agent];
  return new Proxy(agents, {
    get(target, key) {
      if (key === 'list') return exactList;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
    // Cordis traces service methods through their descriptors. A get-only
    // proxy is bypassed by that public tracing layer, re-enabling the scan.
    getOwnPropertyDescriptor(target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      if (descriptor && !descriptor.configurable) return descriptor;
      const value = key === 'list' ? exactList : Reflect.get(target, key, target);
      if (typeof value === 'function') return { configurable: true, enumerable: false, writable: false, value: key === 'list' ? value : value.bind(target) };
      return descriptor;
    },
  });
}
