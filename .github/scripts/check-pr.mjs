// Checks a pull request's title and description (docs/conventions.md section 12, G19).
// The pr-format workflow runs it. It reads the pull request from the event file, never from ${{ }}.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

/** Every problem with the pull request, or none. `template` is the pull request template's text. */
export function prProblems({ title, body }, template) {
  const problems = [];
  if (!/^A[0-9]+ - \S(?:.*[^.\s])?$/.test(title)) {
    problems.push(
      'The title isn\'t the activity, " - " and a plain sentence without a full stop, like "A22 - Add runner timeouts".',
    );
  }
  const length = [...title].length;
  if (length > 60) problems.push(`The title has ${length} characters; G19 allows at most 60.`);
  const lines = body.replaceAll('\r', '').trim().split('\n');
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { pull_request: pr } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const template = readFileSync(new URL('../pull_request_template.md', import.meta.url), 'utf8');
  const problems = prProblems({ title: pr.title, body: pr.body ?? '' }, template);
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
