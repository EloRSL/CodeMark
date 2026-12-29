import { JS_PROGRAM } from '@codemark/core';

export const READY_MARKER = 'CODEMARK_READY\n';
export const START_SIGNAL = '\x01';

const PYTHON_BOOTSTRAP = [
  'import base64',
  'import os',
  'import sys',
  // the program and its arguments, as encoded() below writes them
  'source, *args = [base64.b64decode(p).decode("utf-8") for p in "".join(sys.argv[1:]).split(".")]',
  'sys.argv = ["-c", *args]',
  `sys.stdout.write(${JSON.stringify(READY_MARKER)})`,
  'sys.stdout.flush()',
  `if os.read(0, 1) != bytes([${START_SIGNAL.charCodeAt(0)}]):`,
  '    raise RuntimeError("Missing sandbox start signal")',
  'exec(compile(source, "<student>", "exec"), {"__name__": "__main__"})',
].join('\n');

// Node does the same for JavaScript (S56), so its start isn't timed either (internal-interfaces.md
// section 6, step 5). It waits for both outputs before it ends.
const NODE_BOOTSTRAP = `(() => {
${JS_PROGRAM}
const node = process; // the program deletes the global one
const fs = require('node:fs');
// Node only makes these when they are first read: now, before the program can change what they need
const { stdout: out, stderr: err } = node;
node.exitCode = 1; // when the program breaks what the last lines need
const code = Buffer.from(node.argv.slice(1).join(''), 'base64').toString();
fs.writeSync(1, ${JSON.stringify(READY_MARKER)});
const signal = Buffer.alloc(1);
if (!fs.readSync(0, signal) || signal[0] !== ${START_SIGNAL.charCodeAt(0)}) {
  throw new Error('Missing sandbox start signal');
}
runJavaScript(code, fs.readFileSync(0, 'utf8')).then(({ stdout, stderr, exitCode }) =>
  out.write(stdout, () => err.write(stderr, () => node.exit(exitCode))));
})()`;

/** In Base64, because an argument can't hold a null byte, and in parts, because Linux limits each. */
function encoded(...texts: string[]): string[] {
  const joined = texts.map((text) => Buffer.from(text, 'utf8').toString('base64')).join('.');
  return joined.match(/.{1,65536}/g) ?? [];
}

/** Starts a Python program with these arguments, once the start signal comes. */
export const pythonCommand = (program: string, ...args: string[]): string[] => [
  'python',
  '-I',
  '-B',
  '-u',
  '-c',
  PYTHON_BOOTSTRAP,
  ...encoded(program, ...args),
];

/** Starts a student's JavaScript, once the start signal comes. */
export const nodeCommand = (code: string): string[] => [
  'node',
  '-e',
  NODE_BOOTSTRAP,
  '--',
  ...encoded(code),
];
