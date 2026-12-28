export const READY_MARKER = 'CODEMARK_READY\n';
export const START_SIGNAL = '\x01';

export const PYTHON_BOOTSTRAP = [
  'import base64',
  'import os',
  'import sys',
  'source = base64.b64decode("".join(sys.argv[1:])).decode("utf-8")',
  'sys.argv = ["-c"]',
  `sys.stdout.write(${JSON.stringify(READY_MARKER)})`,
  'sys.stdout.flush()',
  `if os.read(0, 1) != bytes([${START_SIGNAL.charCodeAt(0)}]):`,
  '    raise RuntimeError("Missing sandbox start signal")',
  'exec(compile(source, "<student>", "exec"), {"__name__": "__main__"})',
].join('\n');
