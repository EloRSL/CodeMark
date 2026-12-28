import { RunnerRequest, type RunnerResponse } from '@codemark/contracts';
import { JS_PROGRAM } from '@codemark/core';
import { createOutputBuffer } from './outputBuffer';

// kept from before the student's program runs: it can replace what is global
const now = performance.now.bind(performance);
const encoder = new TextEncoder();

// a name of its own, so an error's line number is the one in the student's code
const runJavaScript = new Function(
  `${JS_PROGRAM}\nreturn runJavaScript;\n//# sourceURL=runJavaScript.js`,
)() as (
  code: string,
  input: string,
) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

function cut(text: string): string {
  const output = createOutputBuffer();
  output.write(encoder.encode(text));
  return output.text();
}

/** Runs one input of a JavaScript solution; main.ts starts a new worker for each. */
self.addEventListener(
  'message',
  (event: MessageEvent) => {
    const port = event.ports[0];
    if (!port) return;
    const send = port.postMessage.bind(port);
    const reply = (response: RunnerResponse) => send(response);

    port.onmessage = async ({ data }: MessageEvent<unknown>) => {
      const { requestId, code, inputs } = RunnerRequest.parse(data);
      try {
        const startedAt = now();
        const { stdout, stderr, exitCode } = await runJavaScript(code, inputs[0]!);
        const result = { exitCode, timedOut: false, durationMs: now() - startedAt };
        const outputs = { stdout: cut(stdout), stderr: cut(stderr) };
        reply({ type: 'result', requestId, results: [{ ...outputs, ...result }] });
      } catch {
        // the program broke what the lines above need; main.ts logs this as the input's crash
        const message = 'The program broke its worker';
        reply({ type: 'error', requestId, code: 'RUNNER_CRASHED', message });
      }
    };

    reply({ type: 'ready', pyodideVersion: '' });
  },
  { once: true },
);
