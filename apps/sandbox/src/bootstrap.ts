export const READY_MARKER = 'CODEMARK_READY\n';
export const START_SIGNAL = '\x01';

export const PYTHON_BOOTSTRAP = [
  'import os',
  'import sys',
  'source = sys.argv[1]',
  'sys.argv = ["-c", *sys.argv[2:]]',
  `sys.stdout.write(${JSON.stringify(READY_MARKER)})`,
  'sys.stdout.flush()',
  `if os.read(0, 1) != bytes([${START_SIGNAL.charCodeAt(0)}]):`,
  '    raise RuntimeError("Missing sandbox start signal")',
  'exec(compile(source, "<string>", "exec"), {"__name__": "__main__"})',
].join('\n');
