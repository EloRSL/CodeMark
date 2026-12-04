import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedRanges } from './mutate-changed.mjs';

const file = (path, ...hunks) =>
  [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, ...hunks].join('\n');

test('hunks that add or change code go to the config that mutates their file', () => {
  const diff = [
    file(
      'packages/core/src/grade.ts',
      '@@ -40 +40 @@',
      '-  if (points >= 9) return 10;',
      '+  if (points > 9) return 10;',
      '@@ -50,0 +51,3 @@',
      '+  // a comment first',
      '+',
      '+  return 6;',
    ),
    file('apps/api/src/modules/exams/routes.ts', '@@ -1,2 +1,2 @@', '-a', '-b', '+c', '+d'),
    file('apps/web/src/lib/api.ts', '@@ -9,0 +10 @@', '+const x = 1;'),
    file('apps/web/src/lib/editor/CodeEditor.tsx', '@@ -3 +3 @@', '-<a/>', '+<b/>'),
    // An added line that starts with "++ " is code, not the next file's header.
    file('packages/core/src/hash.ts', '@@ -7,0 +8,2 @@', '+++ i;', '+return i;'),
    // A generator method starts with "*" too.
    file('packages/core/src/compare.ts', '@@ -20,0 +21 @@', '+  *lines() {'),
  ].join('\r\n');
  assert.deepEqual(changedRanges(diff), {
    'stryker.config.mjs': [
      'packages/core/src/grade.ts:40-40',
      'packages/core/src/grade.ts:51-53',
      'apps/web/src/lib/api.ts:10-10',
      'apps/web/src/lib/editor/CodeEditor.tsx:3-3',
      'packages/core/src/hash.ts:8-9',
      'packages/core/src/compare.ts:21-21',
    ],
    'stryker.api.config.mjs': ['apps/api/src/modules/exams/routes.ts:1-2'],
  });
});

test('comments, blank lines, tests, deletions, screens, tables and other files have nothing to mutate', () => {
  const diff = [
    file(
      'apps/api/src/modules/review/service.ts',
      '@@ -10 +10,6 @@',
      '-// old',
      '+// shortcut: a stand-in',
      '+/**',
      '+ * What it is for.',
      '+ */',
      '+',
      '+   // indented',
    ),
    file('packages/core/src/grade.test.ts', '@@ -1 +1 @@', '-a', '+b'),
    file('packages/core/src/grade.ts', '@@ -5,2 +4,0 @@', '-a', '-b'),
    ['diff --git a/apps/api/src/old.ts b/apps/api/src/old.ts', '--- a/apps/api/src/old.ts'].join(
      '\n',
    ),
    '+++ /dev/null\n@@ -1 +0,0 @@\n-a',
    file('docs/api.md', '@@ -1 +1 @@', '-a', '+b'),
    file('apps/api/test/rows.ts', '@@ -1 +1 @@', '-a', '+b'),
    file('apps/api/src/modules/exams/schema.ts', '@@ -1 +1 @@', '-a', '+b'),
    file('apps/web/src/modules/exams/ExamPage.tsx', '@@ -1 +1 @@', '-a', '+b'),
  ].join('\n');
  assert.deepEqual(changedRanges(diff), {});
});
