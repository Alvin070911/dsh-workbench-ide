import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WorkspacePreferenceStore,
  defaultWorkspacePreferences,
  normalizeWorkspacePreferences,
} from '../dist/client/state/preferences.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

test('workspace preferences round-trip UI state without storing document content', () => {
  const storage = new MemoryStorage();
  const store = new WorkspacePreferenceStore(storage);
  const value = {
    ...defaultWorkspacePreferences(),
    openTabs: ['/work/a.ts', '/work/b.ts'],
    activeFile: '/work/b.ts',
    expandedDirectories: ['/work/src'],
    fontSize: 17,
    lineWrap: true,
    theme: 'dark',
    locale: 'zh-CN',
    mode: 'ide',
  };
  assert.equal(store.save('session-a', '/work', value), true);
  assert.deepEqual(store.load('session-a', '/work'), normalizeWorkspacePreferences(value));
  assert.equal(JSON.stringify([...storage.values.values()]).includes('document body'), false);
});

test('workspace preference identity isolates Sessions and workspace roots', () => {
  const storage = new MemoryStorage();
  const store = new WorkspacePreferenceStore(storage);
  store.save('session-a', '/work', { ...defaultWorkspacePreferences(), openTabs: ['/work/a.ts'] });
  assert.deepEqual(store.load('session-b', '/work').openTabs, []);
  assert.deepEqual(store.load('session-a', '/other').openTabs, []);
});

test('corrupt, unsupported and unavailable storage fail to defaults without throwing', () => {
  const storage = new MemoryStorage();
  const store = new WorkspacePreferenceStore(storage);
  storage.setItem('dsh-workbench-ide:workspace:v1:session%3Aa:%2Fwork', '{bad json');
  assert.deepEqual(store.load('session:a', '/work'), defaultWorkspacePreferences());
  assert.deepEqual(new WorkspacePreferenceStore().load('session-a', '/work'), defaultWorkspacePreferences());
  assert.equal(new WorkspacePreferenceStore().save('session-a', '/work', {}), false);
});

test('preference normalization bounds sizes and removes malformed tab values', () => {
  const value = normalizeWorkspacePreferences({
    openTabs: ['/work/a.ts', '', 7, '/work/a.ts', 'x'.repeat(3000)],
    activeFile: '/outside/secret.ts',
    expandedDirectories: ['\0bad', '/work/src'],
    fontSize: 900,
    explorerWidth: 5,
    chatWidth: NaN,
    bottomHeight: 900,
    theme: 'unknown',
    locale: 'fr',
    lineWrap: 'yes',
  });
  assert.deepEqual(value.openTabs, ['/work/a.ts']);
  assert.equal(value.activeFile, '/work/a.ts');
  assert.deepEqual(value.expandedDirectories, ['/work/src']);
  assert.equal(value.fontSize, 24);
  assert.equal(value.explorerWidth, 180);
  assert.equal(value.chatWidth, 220);
  assert.equal(value.bottomHeight, 480);
  assert.equal(value.theme, 'system');
  assert.equal(value.locale, 'en');
  assert.equal(value.lineWrap, false);
});

test('storage quota errors return false and leave the caller with safe defaults', () => {
  const storage = {
    getItem() { return null; },
    setItem() { throw new Error('quota'); },
    removeItem() { throw new Error('denied'); },
  };
  const store = new WorkspacePreferenceStore(storage);
  assert.equal(store.save('session-a', '/work', defaultWorkspacePreferences()), false);
  assert.equal(store.clear('session-a', '/work'), false);
});

test('workspace preference round-trip preserves layout widths and mode', () => {
  const storage = new MemoryStorage();
  const store = new WorkspacePreferenceStore(storage);
  const value = {
    ...defaultWorkspacePreferences(),
    explorerWidth: 410,
    chatWidth: 305,
    bottomHeight: 240,
    mode: 'agent',
  };
  assert.equal(store.save('session-layout', '/work', value), true);
  const restored = store.load('session-layout', '/work');
  assert.equal(restored.explorerWidth, 410);
  assert.equal(restored.chatWidth, 305);
  assert.equal(restored.bottomHeight, 240);
  assert.equal(restored.mode, 'agent');
});
