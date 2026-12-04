// Mutation testing of a pull request (docs/conventions.md section 12): Stryker mutates only the
// source lines the pull request adds or changes, so every author's new code needs tests that
// catch its mutants. The mutation workflow runs it; `pnpm mutate` mutates everything instead.
// With --plan it only prints `mutate=true` or `mutate=false`, for the workflow to skip the run.
import { execFileSync, spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// Which Stryker config mutates which files (their `mutate` globs).
const CONFIGS = [
  { config: 'stryker.api.config.mjs', file: /^apps\/api\/src\/(?!.*\/schema\.ts$).+\.ts$/ },
  {
    config: 'stryker.config.mjs',
    file: /^(?:packages\/[^/]+\/src\/.+\.ts|apps\/web\/src\/.+\.ts|apps\/web\/src\/lib\/.+\.tsx)$/,
  },
];
const TEST = /\.test\.tsx?$/;
// A blank or comment line has no mutants, and Stryker would still run every test once to find that.
const NOT_CODE = /^\s*(?:$|\/\/|\/\*|\*(?:[\s/]|$))/;

/**
 * The line ranges per config of the hunks that add or change code, from `git diff -U0`:
 * `{ config: ['file:3-7'] }`.
 */
export function changedRanges(diff) {
  const ranges = {};
  let target = null;
  let hunk = null;
  // Added lines still to read in the current hunk; counting them keeps an added line that starts
  // with "++ " from being read as a file header.
  let left = 0;
  for (const line of diff.replaceAll('\r', '').split('\n')) {
    if (left > 0 && line.startsWith('+')) {
      left -= 1;
      if (hunk && !hunk.code && !NOT_CODE.test(line.slice(1))) {
        hunk.code = true;
        (ranges[target.config] ??= []).push(hunk.range);
      }
    } else if (line.startsWith('+++ ')) {
      const path = line.slice(4).replace(/^b\//, '');
      const config = TEST.test(path) ? undefined : CONFIGS.find((c) => c.file.test(path))?.config;
      target = config ? { path, config } : null;
    } else if (line.startsWith('@@ ')) {
      const [, start, count = '1'] = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
      // A hunk that only deletes lines has no added line, so it is never kept.
      left = Number(count);
      const end = Number(start) + left - 1;
      hunk = target ? { range: `${target.path}:${start}-${end}`, code: false } : null;
    }
  }
  return ranges;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // The checkout is GitHub's merge of the pull request into its base, so HEAD^1 is the base.
  const diff = execFileSync('git', ['diff', '-U0', 'HEAD^1', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  const ranges = changedRanges(diff);
  const plan = process.argv.includes('--plan');
  if (Object.keys(ranges).length === 0) {
    process.stderr.write('The pull request changes no code that Stryker mutates.\n');
  }
  for (const [config, list] of Object.entries(ranges)) {
    process.stderr.write(`\n${config}: ${list.length} changed line ranges\n`);
    if (plan) {
      process.stderr.write(`${list.join('\n')}\n`);
      continue;
    }
    // With --mutate, the configs stop each mutant at its first failing test and break at 80%.
    const run = spawnSync('pnpm', ['exec', 'stryker', 'run', config, '--mutate', list.join(',')], {
      stdio: 'inherit',
    });
    if (run.error) throw run.error;
    // Stryker has printed why; the other config still runs, so one run shows every failure.
    if (run.status !== 0) process.exitCode = 1;
  }
  if (plan) process.stdout.write(`mutate=${Object.keys(ranges).length > 0}\n`);
}
