# Role log: sandbox

What the server sandbox adds to the docs, and where it differs from them.
Rules and format: `conventions.md` G20 and section 11.

## Added

### Server sandbox (S44, timursic2)

- Where: `apps/sandbox/`.
- What: a TypeScript service running on Node.js and rootless Podman,
  using a digest-pinned CPython 3.14.2 slim image. It executes hidden
  tests in fresh containers and connects to the sandbox API.
- Why: S44, SEC-14 and the implementation approved in issue #174.
- Added: 2026-12-27.

### Sandbox resource limits

- Where: `packages/contracts/src/limits.ts`, `apps/sandbox/src/container.ts`.
- What: 128 MiB memory, one CPU, 32 processes and threads, and a 16 MiB
  temporary filesystem per container.
- Why: bounded execution of untrusted code, verified on the Linux test server.
- Added: 2026-12-27.

### Sandbox polling and API failure handling

- Where: `apps/sandbox/src/api.ts`, `batch.ts`, `poll.ts`, `main.ts`.
- What: authenticated polling, sequential batch execution, omission of
  infrastructure failures, retry of pending results and process termination
  on permanent API errors.
- Added: 2026-12-27.

## Changed

### Native sandbox process exit codes

- Docs: `internal-interfaces.md` section 6, `types.md`, `api.md` #36.
- Code: `apps/sandbox/src/runner.ts` and `runner.cases.ts`.
- What: the sandbox preserves native exit codes and bounded output before
  a crash. Each remaining input runs in a fresh container.
- Why: native OS exit codes differ from the browser runner's synthetic
  crash result. Rok approved keeping the native behaviour on 2026-12-27.
- Added: 2026-12-27.

## Verification

- 119 sandbox tests passed on Linux, including 34 Podman integration tests.
- Local API integration verified successful and unsuccessful student
  programs, repeated result submission, grading job deduplication and
  late-submission queue processing.
- Production deployment and automatic service startup are verified separately.