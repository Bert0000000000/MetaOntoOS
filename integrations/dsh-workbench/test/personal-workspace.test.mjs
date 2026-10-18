import test from 'node:test';
import assert from 'node:assert/strict';
import {latestPersonalSession, personalWorkspaceTarget} from '../src/personal-workspace.mjs';

test('personal workspace restores its newest non-blank, non-archived session', () => {
  const workspace = {
    path: '/workspace/deepseek-harness/default-workspace',
    sessionIds: ['blank', 'archived', 'other-cwd', 'old', 'new'],
  };
  const sessions = {
    byId: {
      blank: {id: 'blank', blank: true, cwd: workspace.path, updatedAt: 99},
      archived: {id: 'archived', blank: false, cwd: workspace.path, updatedAt: 98},
      'other-cwd': {id: 'other-cwd', blank: false, cwd: '/workspace', updatedAt: 97},
      old: {id: 'old', blank: false, cwd: workspace.path, updatedAt: 10},
      new: {id: 'new', blank: false, cwd: workspace.path, updatedAt: 20},
    },
  };
  assert.equal(latestPersonalSession(workspace, sessions, ['archived']), 'new');
  assert.equal(latestPersonalSession(workspace, sessions, ['archived', 'new']), 'old');
  assert.equal(latestPersonalSession(workspace, {byId: {}}, []), undefined);
});

test('personal workspace never replaces a Session the user already selected', () => {
  const workspace = {workspaceId: 'workspace-1', path: '/workspace/deepseek-harness/default-workspace', sessionIds: ['old']};
  const sessions = {byId: {old: {id: 'old', blank: false, cwd: workspace.path, updatedAt: 10}}};
  assert.deepEqual(personalWorkspaceTarget(workspace, sessions, [], undefined), {kind: 'session', id: 'old'});
  assert.equal(personalWorkspaceTarget(workspace, sessions, [], 'new'), undefined);
});

test('personal workspace opens the Workspace when it has no restorable Session', () => {
  const workspace = {workspaceId: 'workspace-1', path: '/workspace/deepseek-harness/default-workspace', sessionIds: ['blank']};
  const sessions = {byId: {blank: {id: 'blank', blank: true, cwd: workspace.path, updatedAt: 99}}};
  assert.deepEqual(personalWorkspaceTarget(workspace, sessions, [], undefined), {kind: 'workspace', id: 'workspace-1'});
});
