import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { prProblems } from './check-pr.mjs';

const template = readFileSync(new URL('../pull_request_template.md', import.meta.url), 'utf8');

// Pull request #38, which follows the rules, with the reviews line section 8 now asks for.
// A description typed on GitHub has \r\n line ends.
const reviews = 'Reviews: /code-review high and /ponytail-review, all fixed.';
const good = {
  title: 'A13 - Make runner failures loud and traceable',
  body: `S22, G21, G12, G2, SEC-8\r\n\r\nBound Pyodide loading time.\r\n\r\nCloses #29.\r\n\r\n${reviews}\r\n\r\nRole log: nothing to add.`,
};

test('a pull request that follows the rules passes', () => {
  assert.deepEqual(prProblems(good, template), []);
});

test('the unchanged template fails on every placeholder', () => {
  assert.equal(prProblems({ ...good, body: template }, template).length, 4);
});

test('pull request #36 fails on its title length and the missing reviews line', () => {
  const problems = prProblems(
    {
      title: 'A13 - Submissions tables, hidden_results tables, sumissions.create',
      body: 'M1: Creating submissions, relevant DB tables\n\nImplements submissions.create.\n\nRole log: nothing to add.',
    },
    template,
  );
  assert.equal(problems.length, 2);
  assert.match(problems[0], /66 characters/);
  assert.match(problems[1], /"Reviews:"/);
});

test('a title not named after its activity fails', () => {
  assert.equal(prProblems({ ...good, title: 'Make runner failures loud' }, template).length, 1);
  assert.equal(
    prProblems({ ...good, title: 'A13 - Make runner failures loud.' }, template).length,
    1,
  );
});

test('a description without a role log line fails', () => {
  assert.deepEqual(prProblems({ ...good, body: `S22\n\nText.\n\n${reviews}` }, template), [
    'The description has no "Role log:" line (section 8).',
  ]);
});

test('a description without a reviews line, or with an empty one, fails', () => {
  const problem = 'The description has no "Reviews:" line (section 8).';
  for (const line of ['', 'Reviews:', 'Reviews: ', 'reviews: /code-review high'])
    assert.deepEqual(
      prProblems(
        { ...good, body: `S22\n\nText.\n\n${line}\n\nRole log: nothing to add.` },
        template,
      ),
      [problem],
    );
});
