import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const init = readFileSync('apps/web/public/theme-init.js', 'utf8');

function boot(initial: string | null, dark: boolean, blocked = false) {
  let value = initial;
  const root = { dataset: { theme: '' }, style: { colorScheme: '', backgroundColor: '' } };
  const meta = { content: '' };
  let systemChanged!: () => void;
  let storageChanged!: (event: { key: string | null }) => void;
  const media = {
    matches: dark,
    addEventListener: (_: string, listener: () => void) => {
      systemChanged = listener;
    },
  };
  const win = {
    matchMedia: () => media,
    addEventListener: (_: string, listener: typeof storageChanged) => {
      storageChanged = listener;
    },
    zhixueTheme: {} as {
      setPreference(mode: string): void;
      getSnapshot(): { preference: string; resolved: string };
      subscribe(listener: () => void): () => void;
    },
  };
  runInNewContext(init, {
    window: win,
    document: { documentElement: root, querySelector: () => meta },
    localStorage: {
      getItem() {
        if (blocked) throw new Error('storage unavailable');
        return value;
      },
      setItem(key: string, mode: string) {
        if (blocked) throw new Error('storage unavailable');
        assert.equal(key, 'zhixue.theme');
        value = mode;
      },
    },
  });
  return {
    root,
    meta,
    store: win.zhixueTheme,
    saved: () => value,
    system(matches: boolean) {
      media.matches = matches;
      systemChanged();
    },
    storage(mode: string | null, key: string | null = 'zhixue.theme') {
      value = mode;
      storageChanged({ key });
    },
  };
}

test('first paint selects valid saved mode, falls back to the OS for missing or invalid values', () => {
  for (const [stored, osDark, expected] of [
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['system', true, 'dark'],
    ['invalid', true, 'dark'],
    [null, false, 'light'],
  ] as const) {
    const state = boot(stored, osDark);
    assert.equal(state.root.dataset.theme, expected);
    assert.equal(state.root.style.colorScheme, expected);
    assert.equal(state.meta.content, expected === 'dark' ? '#101522' : '#f5f7fb');
  }
});

test('fixed choices survive system changes; system choice tracks changes and unsubscribe stops updates', () => {
  const state = boot(null, true);
  let count = 0;
  const unsubscribe = state.store.subscribe(() => count++);
  state.store.setPreference('light');
  assert.equal(state.saved(), 'light');
  state.system(false);
  state.system(true);
  assert.equal(state.root.dataset.theme, 'light');
  assert.equal(count, 1);
  state.store.setPreference('system');
  state.system(false);
  assert.equal(state.root.dataset.theme, 'light');
  assert.equal(count, 3);
  unsubscribe();
  state.system(true);
  assert.equal(count, 3);
});

test('storage changes from other tabs and storage clearing update the active choice', () => {
  const state = boot('light', true);
  state.storage('dark');
  assert.equal(state.root.dataset.theme, 'dark');
  state.storage(null, null);
  assert.equal(state.store.getSnapshot().preference, 'system');
  state.system(false);
  assert.equal(state.root.dataset.theme, 'light');
});

test('storage denial preserves OS default and allows a temporary explicit choice', () => {
  const state = boot(null, true, true);
  state.store.setPreference('light');
  assert.equal(state.root.dataset.theme, 'light');
  assert.equal(state.saved(), null);
});
