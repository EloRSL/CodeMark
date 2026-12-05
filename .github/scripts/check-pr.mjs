// Checks a pull request's branch, title and description (docs/conventions.md section 12, G19),
// and the ending of every role log entry it adds (section 11).
// The pr-format workflow runs it. It reads the pull request from the event file, never from ${{ }}.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const ID = String.raw`[A-Z]+-?[0-9]+(?:-[0-9]+)?`;
const FIRST_LINE = new RegExp(`^M[1-6]: ${ID}(?:, ${ID})*$`);

/** Every problem with the pull request, or none. `template` is the pull request template's text. */
export function prProblems({ branch, title, body }, template) {
  const problems = [];
  const branchActivity = /^A([0-9]+)-[a-z0-9]+(?:-[a-z0-9]+)*$/.exec(branch)?.[1];
  const titleActivity = /^A([0-9]+) - \S(?:.*[^.\s])?$/.exec(title)?.[1];
  if (!branchActivity) {
    problems.push(
      `The branch "${branch}" isn't the activity, a hyphen and lowercase words, like A22-runner-timeouts. Push the commits to a new branch from main with such a name and open a new pull request.`,
    );
  }
  if (!titleActivity) {
    problems.push(
      'The title isn\'t the activity, " - " and a plain sentence without a full stop, like "A22 - Add runner timeouts".',
    );
  }
  if (branchActivity && titleActivity && branchActivity !== titleActivity) {
    problems.push(`The branch is for A${branchActivity}, but the title for A${titleActivity}.`);
  }
  const length = [...title].length;
  if (length > 60) problems.push(`The title has ${length} characters; G19 allows at most 60.`);
  const lines = body.replaceAll('\r', '').trim().split('\n');
  if (!FIRST_LINE.test(lines[0])) {
    problems.push(
      `The description's first line, "${lines[0].slice(0, 80)}", isn't the milestone and the scope and rule IDs, like "M3: S12, G21, SEC-1".`,
    );
  }
  if (!lines.some((line) => /^Reviews: \S/.test(line))) {
    problems.push('The description has no "Reviews:" line (section 8).');
  }
  if (!lines.some((line) => /^Role log: \S/.test(line))) {
    problems.push('The description has no "Role log:" line (section 8).');
  }
  for (const placeholder of template.match(/\[[^\]]+\]/g) ?? []) {
    if (body.includes(placeholder)) problems.push(`Replace the template's ${placeholder}.`);
  }
  return problems;
}

/**
 * Every role-log entry the pull request adds whose last line isn't "- Added: <date>, pull request
 * #<number>." (section 11). `diff` is `git diff -U9999` of `docs/log/`, so it holds whole files;
 * an entry is new when all its lines are added, so edits to older entries don't count.
 */
export function roleLogProblems(diff, number) {
  const ending = new RegExp(`^- Added: \\d{4}-\\d{2}-\\d{2}, pull request #${number}\\.$`);
  const problems = [];
  let file = '';
  let inHunk = false;
  let entry;
  const finish = () => {
    if (entry?.isNew && !ending.test(entry.last)) {
      problems.push(
        `The new role log entry "${entry.heading}" in ${file} doesn't end with the line "- Added: <date>, pull request #${number}." (section 11).`,
      );
    }
    entry = undefined;
  };
  for (const raw of diff.replaceAll('\r', '').split('\n')) {
    if (raw.startsWith('diff ')) {
      finish();
      inHunk = false;
    } else if (!inHunk) {
      if (raw.startsWith('+++ ')) file = raw.replace(/^\+\+\+ b\//, '');
      inHunk = raw.startsWith('@@');
    } else if (!/^(@@|-|\\)/.test(raw)) {
      // Removed lines and "\ No newline at end of file" aren't in the new file.
      const added = raw.startsWith('+');
      const line = raw.slice(1).trim();
      if (line.startsWith('#')) {
        finish();
        if (line.startsWith('### ')) entry = { heading: line.slice(4), isNew: added, last: '' };
      } else if (entry && line) {
        entry.isNew &&= added;
        entry.last = line;
      }
    }
  }
  finish();
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const template = readFileSync(new URL('../pull_request_template.md', import.meta.url), 'utf8');
  // The checkout is GitHub's merge of the pull request into its base, so HEAD^1 is the base.
  const logDiff = execFileSync('git', ['diff', '-U9999', 'HEAD^1', 'HEAD', '--', 'docs/log/'], {
    encoding: 'utf8',
  });
  const problems = [
    ...prProblems({ branch: pr.head.ref, title: pr.title, body: pr.body ?? '' }, template),
    ...roleLogProblems(logDiff, pr.number),
  ];
  // % starts an escape in a workflow command, so a % in a title must not be read as one.
  for (const problem of problems)
    process.stdout.write(`::error::${problem.replaceAll('%', '%25')}\n`);
  if (problems.length > 0) {
    process.stdout.write(
      'See docs/conventions.md section 12 and G19. Edit the title or description and this check runs again.\n',
    );
    process.exitCode = 1;
  }
}
