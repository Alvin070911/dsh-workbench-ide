import test from 'node:test';
import assert from 'node:assert/strict';
import { searchWorkspaceNames } from '../dist/client/client/workspace.js';

function listing(entries, truncated = false) { return { entries, truncated }; }

test('workspace name search walks nested directories and returns stable relative paths', async () => {
  const tree = {
    '/workspace': listing([{ name: 'src', type: 'directory' }, { name: 'README.md', type: 'file' }]),
    '/workspace/src': listing([{ name: 'App.tsx', type: 'file' }, { name: 'nested', type: 'directory' }]),
    '/workspace/src/nested': listing([{ name: 'app.test.ts', type: 'file' }]),
  };
  const result = await searchWorkspaceNames('/workspace', 'app', async path => tree[path]);
  assert.deepEqual(result.matches.map(item => item.relativePath), ['src/App.tsx', 'src/nested/app.test.ts']);
  assert.equal(result.directoriesVisited, 3);
  assert.equal(result.truncated, false);
});

test('workspace name search never traverses unsupported or symbolic-link entries', async () => {
  const calls = [];
  const tree = {
    '/workspace': listing([{ name: 'linked', type: 'other' }, { name: 'safe', type: 'directory' }]),
    '/workspace/safe': listing([{ name: 'match.txt', type: 'file' }]),
  };
  const result = await searchWorkspaceNames('/workspace', 'match', async path => { calls.push(path); return tree[path]; });
  assert.deepEqual(calls, ['/workspace', '/workspace/safe']);
  assert.equal(result.matches[0].relativePath, 'safe/match.txt');
});

test('workspace name search enforces traversal caps and reports incomplete results', async () => {
  const result = await searchWorkspaceNames('/workspace', 'x', async path => listing(
    Array.from({ length: 4 }, (_, index) => ({ name: 'dir' + index, type: 'directory' })),
  ), undefined, { maxDirectories: 2, maxEntries: 100, maxDepth: 8 });
  assert.equal(result.directoriesVisited, 2);
  assert.equal(result.truncated, true);
});

test('workspace name search observes cancellation before requesting more directories', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    searchWorkspaceNames('/workspace', 'x', async () => {
      calls++;
      controller.abort();
      return listing([{ name: 'nested', type: 'directory' }]);
    }, controller.signal),
    error => error?.name === 'AbortError',
  );
  assert.equal(calls, 1);
});

test('workspace name search marks max-depth directories as incomplete', async () => {
  const result = await searchWorkspaceNames('/workspace', 'match', async path => {
    if (path === '/workspace') return listing([{ name: 'nested', type: 'directory' }]);
    return listing([{ name: 'match.txt', type: 'file' }]);
  }, undefined, { maxDirectories: 10, maxEntries: 100, maxDepth: 0 });
  assert.equal(result.directoriesVisited, 1);
  assert.equal(result.truncated, true);
  assert.equal(result.matches.length, 0);
});

test('workspace name search does not mark an exactly exhausted directory cap as truncated', async () => {
  const tree = {
    '/workspace': listing([{ name: 'one', type: 'directory' }]),
    '/workspace/one': listing([{ name: 'match.txt', type: 'file' }]),
  };
  const result = await searchWorkspaceNames('/workspace', 'match', async path => tree[path], undefined, {
    maxDirectories: 2, maxEntries: 10, maxDepth: 4,
  });
  assert.equal(result.directoriesVisited, 2);
  assert.equal(result.truncated, false);
  assert.equal(result.matches.length, 1);
});

test('workspace name search does not mark an exactly exhausted entry cap as truncated', async () => {
  const result = await searchWorkspaceNames('/workspace', 'match', async () => listing([
    { name: 'match.txt', type: 'file' },
  ]), undefined, { maxDirectories: 10, maxEntries: 1, maxDepth: 4 });
  assert.equal(result.entriesVisited, 1);
  assert.equal(result.matches.length, 1);
  assert.equal(result.truncated, false);
});

test('workspace name search marks entry-cap overflow as truncated', async () => {
  const result = await searchWorkspaceNames('/workspace', 'match', async () => listing([
    { name: 'match.txt', type: 'file' },
    { name: 'other.txt', type: 'file' },
  ]), undefined, { maxDirectories: 10, maxEntries: 1, maxDepth: 4 });
  assert.equal(result.entriesVisited, 1);
  assert.equal(result.truncated, true);
});
