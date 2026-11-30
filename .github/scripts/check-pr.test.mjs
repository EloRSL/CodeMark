import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { prProblems } from './check-pr.mjs';

const template = readFileSync(new URL('../pull_request_template.md', import.meta.url), 'utf8');

// Pull request #38, which follows the rules. A description typed on GitHub has \r\n line ends.
const good = {
  branch: 'A13-runner-failures',
  title: 'A13 - Make runner failures loud and traceable',
  body: 'M1: S22, G21, G12, G2, SEC-8\r\n\r\nBound Pyodide loading time.\r\n\r\nCloses #29.\r\n\r\nRole log: nothing to add.',
};

test('a pull request that follows the rules passes', () => {
  assert.deepEqual(prProblems(good, template), []);
  assert.deepEqual(
    prProblems(
      { ...good, body: 'M4: ADR4-4, DM-2, D19\n\nText.\n\nRole log: nothing to add.' },
      template,
    ),
    [],
  );
});

test('the unchanged template fails on its first line and every placeholder', () => {
  assert.equal(prProblems({ ...good, body: template }, template).length, 4);
});

test('pull request #36 fails on its title length and its first line', () => {
  const problems = prProblems(
    {
      branch: 'A13-submission-create',
      title: 'A13 - Submissions tables, hidden_results tables, sumissions.create',
      body: 'M1: Creating submissions, relevant DB tables\n\nImplements submissions.create.\n\nRole log: nothing to add.',
    },
    template,
  );
  assert.equal(problems.length, 2);
  assert.match(problems[0], /66 characters/);
  assert.match(problems[1], /first line/);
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
  assert.equal(prProblems({ ...good, body: 'M1: S22\n\nText.' }, template).length, 1);
});
