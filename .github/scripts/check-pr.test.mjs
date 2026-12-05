import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { prProblems, roleLogProblems } from './check-pr.mjs';

const template = readFileSync(new URL('../pull_request_template.md', import.meta.url), 'utf8');

// Pull request #38, which follows the rules, with the reviews line section 8 now asks for.
// A description typed on GitHub has \r\n line ends.
const reviews = 'Reviews: /code-review high and /ponytail-review, all fixed.';
const good = {
  branch: 'A13-runner-failures',
  title: 'A13 - Make runner failures loud and traceable',
  body: `M1: S22, G21, G12, G2, SEC-8\r\n\r\nBound Pyodide loading time.\r\n\r\nCloses #29.\r\n\r\n${reviews}\r\n\r\nRole log: nothing to add.`,
};

test('a pull request that follows the rules passes', () => {
  assert.deepEqual(prProblems(good, template), []);
  assert.deepEqual(
    prProblems(
      {
        ...good,
        body: `M4: ADR4-4, DM-2, D19\n\nText.\n\n${reviews}\n\nRole log: nothing to add.`,
      },
      template,
    ),
    [],
  );
});

test('the unchanged template fails on its first line and every placeholder', () => {
  assert.equal(prProblems({ ...good, body: template }, template).length, 5);
});

test('pull request #36 fails on its title length, its first line and the missing reviews line', () => {
  const problems = prProblems(
    {
      branch: 'A13-submission-create',
      title: 'A13 - Submissions tables, hidden_results tables, sumissions.create',
      body: 'M1: Creating submissions, relevant DB tables\n\nImplements submissions.create.\n\nRole log: nothing to add.',
    },
    template,
  );
  assert.equal(problems.length, 3);
  assert.match(problems[0], /66 characters/);
  assert.match(problems[1], /first line/);
  assert.match(problems[2], /"Reviews:"/);
});

test('a branch or title not named after its activity fails', () => {
  assert.equal(prProblems({ ...good, branch: 'butarca/exams' }, template).length, 1);
  assert.equal(prProblems({ ...good, branch: 'A0-runner-failures' }, template).length, 1);
  assert.equal(prProblems({ ...good, title: 'Make runner failures loud' }, template).length, 1);
  assert.equal(
    prProblems({ ...good, title: 'A13 - Make runner failures loud.' }, template).length,
    1,
  );
});

test('a description without a role log line fails', () => {
  assert.deepEqual(prProblems({ ...good, body: `M1: S22\n\nText.\n\n${reviews}` }, template), [
    'The description has no "Role log:" line (section 8).',
  ]);
});

test('a description without a reviews line, or with an empty one, fails', () => {
  const problem = 'The description has no "Reviews:" line (section 8).';
  for (const line of ['', 'Reviews:', 'Reviews: ', 'reviews: /code-review high'])
    assert.deepEqual(
      prProblems(
        { ...good, body: `M1: S22\n\nText.\n\n${line}\n\nRole log: nothing to add.` },
        template,
      ),
      [problem],
    );
});

// git diff -U9999 of docs/log/: whole files, with + on the lines the pull request adds.
const header = (file) =>
  `diff --git a/${file} b/${file}\nindex 1111111..2222222 100644\n--- a/${file}\n+++ b/${file}\n@@ -1,9 +1,14 @@\n`;
const logDiff = (lines) => header('docs/log/exams.md') + lines.join('\n') + '\n';
const oldEntry = [
  ' ## Changed',
  ' ',
  ' ### Save feedback',
  ' - Docs: one thing.',
  ' - Added: 2026-11-25, pending review.',
];

test('a new role log entry that ends with this pull request passes', () => {
  const diff = logDiff([
    ' ## Added',
    ' ',
    '+### `exampleFormat()`',
    '+- What: formats.',
    '+- Added: 2026-12-03, pull request #57.',
    '+',
    ...oldEntry,
  ]);
  assert.deepEqual(roleLogProblems(diff, 57), []);
  assert.deepEqual(roleLogProblems(diff.replaceAll('\n', '\r\n'), 57), []);
});

test("pull request #57's entry without its number fails, and so does another number", () => {
  const diff = logDiff([
    ' ## Changed',
    ' ',
    '+### Complete exam editor controls',
    '+- What: adds controls.',
    '+- Added: 2026-12-03.',
    '+',
    ' ### Older',
    ' - Added: 2026-11-22, pull request #5.',
  ]);
  const problems = roleLogProblems(diff, 57);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /"Complete exam editor controls" in docs\/log\/exams\.md/);
  assert.match(problems[0], /pull request #57\./);
  assert.equal(
    roleLogProblems(diff.replace('2026-12-03.', '2026-12-03, pull request #5.'), 57).length,
    1,
  );
});

test('edited, moved-out and deleted older entries need no number', () => {
  assert.deepEqual(
    roleLogProblems(
      logDiff([
        ' ## Changed',
        ' ',
        ' ### Save feedback',
        '-- Docs: one thing.',
        '+- Docs: another thing.',
        ' - Added: 2026-11-25, pending review.',
      ]),
      57,
    ),
    [],
  );
  assert.deepEqual(
    roleLogProblems(
      logDiff([
        ' ## Changed',
        ' ',
        '-### Save feedback',
        '-- Docs: one thing.',
        '-- Added: 2026-11-25, pending review.',
        ' ',
        ' Nothing yet.',
      ]),
      57,
    ),
    [],
  );
});

test('a new role log file is checked from its first entry, and the next file starts fresh', () => {
  const newFile =
    'diff --git a/docs/log/new.md b/docs/log/new.md\nnew file mode 100644\nindex 0000000..3333333\n--- /dev/null\n+++ b/docs/log/new.md\n@@ -0,0 +1,4 @@\n+## Added\n+\n+### `newThing()`\n+- Added: 2026-12-03, pull request #60.\n';
  assert.deepEqual(roleLogProblems(newFile + logDiff(oldEntry), 60), []);
  assert.equal(roleLogProblems(logDiff(['+### `a()`', '+- What: a.']) + newFile, 60).length, 1);
});
