export const READY_MARKER = 'CODEMARK_READY\n';

export const PYTHON_BOOTSTRAP = [
  'import sys',
  'source = sys.argv[1]',
  'sys.argv = ["-c"]',
  `sys.stdout.write(${JSON.stringify(READY_MARKER)})`,
  'sys.stdout.flush()',
  'exec(compile(source, "<string>", "exec"), {"__name__": "__main__"})',
].join('\n');
