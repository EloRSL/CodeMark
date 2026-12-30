# Server sandbox

The server sandbox implements S44 and SEC-14. It checks hidden tests after
an exam closes, using the sandbox API described in `docs/api.md` #36 and #37.

## Requirements

- Linux with cgroups v2.
- Node.js 22 or newer.
- pnpm, using the repository's pinned version.
- Rootless Podman with working CPU, memory and process limits.
- The image built from `apps/sandbox/Containerfile`, pinned by digest.

The service needs no additional runtime npm dependencies after bundling.
It does not require a root account or a Docker daemon.

## Image

One image runs every language: Python 3.14.2 slim, whose SQLite runs SQL, with
Node for JavaScript. Both base images are pinned in `apps/sandbox/Containerfile`.
Build it from the repository root, then read its digest:

```sh
podman build -t codemark-sandbox -f apps/sandbox/Containerfile apps/sandbox
podman image inspect --format '{{.Digest}}' localhost/codemark-sandbox
```

`SANDBOX_IMAGE` is then `localhost/codemark-sandbox@<digest>`.

Keep the Python version aligned with the browser runner.
Containers use `--pull=never`, so execution never downloads an image.

## Build and tests

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @codemark/sandbox typecheck
pnpm --filter @codemark/sandbox build
pnpm exec vitest run --project sandbox
```

Without `SANDBOX_TEST_IMAGE`, the Podman integration tests are skipped.
`SANDBOX_TEST_PYTHON=python3` runs the Python and SQL tests without a
container, as CI does, only on Linux. The JavaScript ones always run, with the
computer's Node.

To run the full suite on Linux:

```sh
export SANDBOX_TEST_IMAGE='localhost/codemark-sandbox@<digest>'
export SANDBOX_SECRET='local-integration-test-only'

pnpm exec vitest run --project sandbox
podman ps -a

unset SANDBOX_TEST_IMAGE SANDBOX_SECRET
```

Use only a dummy secret for integration tests.

## Configuration

The service reads these environment variables:

| Variable             | Meaning                                            |
| -------------------- | -------------------------------------------------- |
| `SANDBOX_API_ORIGIN` | HTTPS origin of the App Worker                     |
| `SANDBOX_SECRET`     | Bearer secret shared with the Worker's sandbox API |
| `SANDBOX_IMAGE`      | The image above, pinned by digest                  |

Keep the real secret outside the repository in a restricted environment file.
Never include it in commands saved to shell history, logs or pull requests.

After building and providing the environment, start the service with:

```sh
pnpm --filter @codemark/sandbox start
```

The built entry point is `apps/sandbox/dist/main.js`.
It can also run directly with Node.js outside the repository.

## Execution and isolation

Each input runs in a fresh container. Containers have:

- No network access.
- An unprivileged user.
- A read-only root filesystem.
- A 16 MiB writable temporary filesystem.
- A 256 MiB memory limit without additional swap.
- A quota of one CPU.
- A limit of 32 processes and threads.
- No added Linux capabilities or privilege escalation.

The bootstrap (`src/bootstrap.ts`) signals readiness before receiving the input and
executing student code. The execution timer starts at readiness.

Stdout and stderr are bounded by `LIMITS.storedOutputBytes`.
The measured execution duration is also checked against the requested time
limit, independently of the Node.js timer callback. Both allow `PODMAN_MS`
(`src/runner.ts`) more, because the clock also counts how long Podman takes to
report the end of a program.

An independent Podman watchdog limits container execution to 30 seconds,
including the readiness allowance and maximum student execution time.

Containers are removed after execution, including after a timeout or crash.
A cleanup failure stops the service before another input or submission runs.
The sandbox secret is not passed to Podman or student code.

SQL and JavaScript run through our own programs (`SQL_PROGRAM` and `JS_PROGRAM`
in `packages/core/src/languages.ts`), as in the browser runner. They get
the student's code as an argument, never inside their text. For JavaScript the
container starts Node, which waits for the same signal.

Source code is transferred in bounded Base64 arguments to preserve null
bytes and support the maximum allowed source size without exceeding the
Linux per-argument size limit.

The sandbox preserves native process exit codes and output produced before
a crash. These can differ from the browser runner's synthetic crash result.

It also allows a little more than the browser runner: JavaScript can recurse
deeper and `import()` Node's modules, and SQL has the functions of a newer
SQLite (`concat`, `string_agg`). Such a program already fails the student's
public tests in the browser, but its hidden tests pass here. Blocking them
would need a parser and an SQLite of our own.

## API polling and failures

The service processes one batch at a time and opens no listening port.
When no exam is queued, it waits for `LIMITS.sandboxPollMs`.

Infrastructure failures omit the affected submission rather than returning
a failed student test.

Transient API failures are retried. Pending results remain in memory and
are resubmitted without executing the batch again.

HTTP 400, 404 and 409 responses to result submissions cause the sandbox
to discard pending results, log the rejection and request the next batch.
Other permanent API failures and container cleanup failures stop the process
with a nonzero exit code.
Pending results are not persisted across process restarts.

The API's queue and lease rules allow the professor's browser to take over
when the sandbox is unavailable.

## Operation

Run exactly one instance of the service as an unprivileged account under
a service manager. Keep its environment file readable only by the service
account.

When it starts, the service runs a small program in each language and asks the
API only for submissions in those that work; its log names them. The professor's
browser checks the others. Without Python it refuses to start.

Before polling the API, the service verifies rootless Podman, cgroups v2
and the availability of CPU, memory and PID controllers. It removes stale
containers labelled `codemark.sandbox=true` and refuses to start if any
of these checks fail.

Unlabelled containers are not removed automatically.

Monitor service failures and verify that no sandbox containers remain
after execution. Before enabling automatic restart, verify rootless
Podman and the service manager after a coordinated server restart.

Server addresses, account names and production credentials are not part
of this repository.
