// Sets the merge-check status: it passes only while a teammate's "Checked before merging:" comment
// is the last thing anyone wrote on the pull request (docs/review.md section 3). Whoever merges
// writes it, and that isn't always the author: butarca merges lukaazman's pull requests.
// The merge-check workflow runs it after every push, comment and review.
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const CHECK = /^[\s*_#]*checked before merging\W+\w/i;
const ASK = 'Ask your AI to check this pull request before merging.';
// The repository is public, so anyone can comment; only these can merge.
const TEAM = ['OWNER', 'COLLABORATOR'];

/**
 * The status of a pull request. `written` is every issue comment, review and inline review
 * comment, as the API returns them. A review without text and a bot's comment aren't writing. An
 * edited comment is, since it changes `updated_at`; an edited review keeps its `submitted_at`, so
 * it isn't.
 */
export function mergeCheck(written) {
  const texts = written.filter(({ user, body }) => user?.type !== 'Bot' && body?.trim());
  const at = (text) => text.updated_at ?? text.submitted_at;
  const last = texts.reduce(
    (newest, text) => (newest && at(newest) >= at(text) ? newest : text),
    undefined,
  );
  const isCheck = (text) => TEAM.includes(text.author_association) && CHECK.test(text.body);
  if (last && isCheck(last)) return { state: 'success', description: 'Checked before merging.' };
  if (!texts.some(isCheck)) return { state: 'pending', description: ASK };
  return {
    state: 'pending',
    description: `${last.user?.login ?? 'Someone'} wrote something after the check. Ask your AI to check this pull request again.`,
  };
}

// `node .github/scripts/merge-check.mjs <number>`, with GH_TOKEN and GITHUB_REPOSITORY set.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repo = `repos/${process.env.GITHUB_REPOSITORY}`;
  const number = process.argv[2];
  const gh = (...args) =>
    execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 1e8 });
  // shortcut: if this first read fails, nothing is posted and an older pass stays (the failed run
  // shows only in the Actions tab); retry it here if that ever happens.
  const pr = JSON.parse(gh(`${repo}/pulls/${number}`));
  const post = ({ state, description }) =>
    gh(
      `${repo}/statuses/${pr.head.sha}`,
      '-f',
      `state=${state}`,
      '-f',
      'context=merge-check',
      '-f',
      `description=${description}`,
    );
  // Pending first, so a failed read below leaves the merge blocked instead of keeping an older pass.
  post({ state: 'pending', description: 'Reading the conversation.' });
  const list = (path) => JSON.parse(gh('--paginate', '--slurp', `${repo}/${path}`)).flat();
  const written = [
    `issues/${number}/comments`,
    `pulls/${number}/reviews`,
    `pulls/${number}/comments`,
  ].flatMap(list);
  const result = mergeCheck(written);
  post(result);
  process.stdout.write(`${result.state}: ${result.description}\n`);
}
