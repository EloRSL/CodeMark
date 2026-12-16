import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeCheck } from './merge-check.mjs';

const comment = (login, minute, body) => ({
  user: { login, type: 'User' },
  author_association: 'COLLABORATOR',
  body,
  updated_at: `2026-12-11T10:${minute}:00Z`,
});
const review = (login, minute, body) => ({
  user: { login, type: 'User' },
  author_association: 'COLLABORATOR',
  body,
  submitted_at: `2026-12-11T10:${minute}:00Z`,
});
const question = comment('timursic2', '01', 'lukaazman, should the timer stop?');
const check = comment('timursic2', '10', '**Checked before merging:** opened #123 for the timer.');
const state = (...written) => mergeCheck(written).state;
const ASK = {
  state: 'pending',
  description: 'Ask your AI to check this pull request before merging.',
};

test('without the check the merge waits', () => {
  assert.deepEqual(mergeCheck([]), ASK);
  assert.deepEqual(mergeCheck([question]), ASK);
});

test('the check as the last thing written passes, in any order the API returns', () => {
  assert.deepEqual(mergeCheck([check, question]), {
    state: 'success',
    description: 'Checked before merging.',
  });
});

test('anything written after the check blocks again and says who wrote it', () => {
  assert.deepEqual(
    mergeCheck([check, review('lukaazman', '20', 'Fine, but fix the table later.')]),
    {
      state: 'pending',
      description:
        'lukaazman wrote something after the check. Ask your AI to check this pull request again.',
    },
  );
  assert.equal(state(check, comment('timursic2', '20', "I'll do it in my next one.")), 'pending');
  assert.equal(
    state(check, { ...question, user: null, updated_at: '2026-12-11T10:20:00Z' }),
    'pending',
  );
});

test('an approval without text and a bot do not count as writing', () => {
  assert.equal(
    state(check, review('lukaazman', '20', ''), review('tzuntar', '21', null)),
    'success',
  );
  assert.equal(
    state(check, {
      ...comment('dependabot[bot]', '22', 'Hi'),
      user: { login: 'dependabot[bot]', type: 'Bot' },
    }),
    'success',
  );
});

test('the check of whoever merges counts, also on a pull request by someone else', () => {
  const opened = comment('lukaazman', '01', 'This builds the exam list of the design.');
  assert.equal(
    state(opened, comment('butarca', '10', 'Checked before merging: nothing was open.')),
    'success',
  );
  assert.equal(
    state({
      ...comment('EloRSL', '10', 'Checked before merging: ok'),
      author_association: 'OWNER',
    }),
    'success',
  );
});

test('only a filled-in check by someone with write access counts', () => {
  for (const author_association of ['NONE', 'CONTRIBUTOR', undefined]) {
    assert.deepEqual(
      mergeCheck([
        { ...comment('stranger', '10', 'Checked before merging: ok'), author_association },
      ]),
      ASK,
    );
  }
  assert.equal(state(comment('timursic2', '10', 'Checked before merging:')), 'pending');
  assert.equal(
    state(comment('timursic2', '10', '> Checked before merging: ok\n\nNot yet.')),
    'pending',
  );
  assert.equal(
    state(check, comment('timursic2', '30', 'Checked before merging: nothing was open.')),
    'success',
  );
});
