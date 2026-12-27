import { LIMITS, type Language } from '@codemark/contracts';

/** A task without a language is a Python task. */
export const languageOf = (task: { language?: Language | undefined }): Language =>
  task.language ?? 'python';

/** How long a new worker of the runner page may take to start: JavaScript loads no Pyodide. */
export const workerLoadMs = (language: Language | undefined): number =>
  language === 'javascript' ? LIMITS.runnerReadyMs : LIMITS.pyodideLoadMs;

/**
 * Runs an SQL solution in Python's SQLite, in the browser and in the server sandbox alike. The
 * student's SQL is the program's first argument, never a part of its text, and the test's tables
 * come on standard input. It prints one line for each row, with | between the columns.
 */
export const SQL_PROGRAM = String.raw`
import re, sqlite3, sys
db = sqlite3.connect(":memory:", isolation_level=None)

def show(value):
    if value is None:
        return "NULL"
    if isinstance(value, float):
        # SQLite versions add decimals up differently, and a long sum shows it from the 14th digit on
        return format(value if value.is_integer() else float(format(value, ".12g")), ".15g")
    return value.hex() if isinstance(value, bytes) else str(value)

def statements(sql):
    part = ""
    for piece in re.split("(;)", sql):
        part += piece
        if piece == ";" and sqlite3.complete_statement(part):
            yield part
            part = ""
    if part.strip():
        yield part

def run(sql, name, out):
    try:
        for statement in statements(sql):
            for row in db.execute(statement):
                if out:
                    print("|".join(map(show, row)))
    except sqlite3.Error as error:
        sys.exit(f"{name}: {error}")

run(sys.stdin.read(), "The test's tables are wrong", False)
run(sys.argv[1], "SQL error", True)
`;

/**
 * The source of `async function runJavaScript(code, input)`, which runs a JavaScript solution in a
 * browser's worker and in Node alike and gives `{ stdout, stderr, exitCode }`. It waits for `await`,
 * but for no timer. A program can change its worker, so every input needs a new one.
 */
export const JS_PROGRAM = String.raw`
async function runJavaScript(code, input) {
  const max = 10240; // LIMITS.storedOutputBytes; the caller cuts by bytes
  const lines = input === '' ? [] : input.replace(/\r?\n$/, '').split(/\r?\n/);
  const later = setTimeout;
  let next = 0, stdout = '', stderr = '', exitCode = 0;
  const show = (value) => {
    if (typeof value !== 'object' || value === null) return String(value);
    try {
      return JSON.stringify(value);
    } catch (error) {
      if (error instanceof Error) delete error.line; // in Safari a line of this program
      throw error;
    }
  };
  const line = (values) => values.map(show).join(' ') + '\n';
  const fail = (error) => {
    if (exitCode) return;
    exitCode = 1;
    if (!(error instanceof Error)) return void (stderr += String(error) + '\n');
    // the innermost line of the student's code; the constructor puts two lines before it
    const at =
      /(?:<anonymous>|> AsyncFunction):(\d+):\d+/.exec(error.stack)?.[1] ?? // Chromium and Node, or Firefox
      error.line; // Safari, whose stack has no lines
    stderr += error.name + ': ' + error.message + (at ? ' (line ' + (at - 2) + ')' : '') + '\n';
  };
  if (typeof process === 'object') {
    process.on('unhandledRejection', fail);
    process.on('uncaughtException', fail); // thrown in a timer
    // what a browser doesn't have either: no solution may pass in one runner and fail in the other
    const own = ['require', 'module', 'exports', 'global', 'Buffer', 'setImmediate'];
    const modules = require('node:module').builtinModules.filter((name) => name !== 'crypto');
    for (const name of [...own, ...modules]) delete globalThis[name];
  } else {
    const failWith = (event) => {
      event.preventDefault();
      fail(event.type === 'error' ? event.error : event.reason);
    };
    self.addEventListener('unhandledrejection', failWith);
    self.addEventListener('error', failWith);
  }
  globalThis.readline = () => (next < lines.length ? lines[next++] : null);
  const log = (...values) => void (stdout.length < max && (stdout += line(values)));
  const error = (...values) => void (stderr.length < max && (stderr += line(values)));
  globalThis.console = { log, info: log, debug: log, error, warn: error };
  const AsyncFunction = (async () => {}).constructor; // so the code can use await anywhere
  let program;
  try {
    program = new AsyncFunction(code);
  } catch (error) {
    fail(error.name + ': ' + error.message); // the engine doesn't say which line
  }
  program?.().catch(fail);
  // every waiting promise runs before a timer does; the second one lets a rejection be reported
  await new Promise((done) => later(() => later(done)));
  return { stdout: stdout.slice(0, max), stderr: stderr.slice(0, max), exitCode };
}
`;
