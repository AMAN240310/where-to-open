import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  loadStoredTheme,
  normalizeTheme,
  saveStoredTheme,
} from '../src/utils/theme.js';

test('normalizeTheme defaults to dark and accepts light', () => {
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('unknown'), 'dark');
  assert.equal(normalizeTheme(null), 'dark');
});

test('loadStoredTheme and saveStoredTheme round-trip persisted preference', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };

  assert.equal(loadStoredTheme(mockStorage), 'dark');
  saveStoredTheme('light', mockStorage);
  assert.equal(map.get(THEME_STORAGE_KEY), 'light');
  assert.equal(loadStoredTheme(mockStorage), 'light');
});

test('applyThemeToDocument updates root dataset, classes, and theme-color meta', () => {
  const classes = new Set(['dark']);
  const metaAttrs = { content: '#050507' };
  const mockDoc = {
    documentElement: {
      dataset: {},
      classList: {
        toggle(name, force) {
          if (force) classes.add(name);
          else classes.delete(name);
        },
      },
    },
    querySelector: () => ({
      setAttribute: (k, v) => {
        metaAttrs[k] = v;
      },
    }),
  };

  applyThemeToDocument('light', mockDoc);
  assert.equal(mockDoc.documentElement.dataset.theme, 'light');
  assert.equal(classes.has('light'), true);
  assert.equal(classes.has('dark'), false);
  assert.equal(metaAttrs.content, '#f3f5f8');

  applyThemeToDocument('dark', mockDoc);
  assert.equal(mockDoc.documentElement.dataset.theme, 'dark');
  assert.equal(classes.has('dark'), true);
  assert.equal(classes.has('light'), false);
  assert.equal(metaAttrs.content, '#050507');
});
