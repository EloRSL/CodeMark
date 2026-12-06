# Role log: foundation and accounts (EloRSL)

What the foundation and accounts code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only EloRSL edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.

## Added

### `useMe().error`
- Where: `apps/web/src/lib/me.ts`; `internal-interfaces.md` section 5 shows `useMe()` without it.
- What: the `me.get` failure other than `UNAUTHENTICATED` (a `NetworkError` while offline, a server error), or `null`. While `me` is null, a page shows `t(errorKey(error))` instead of taking the user as signed out, as `SignedInLayout` and `SignInPage` do.
- Added: 2026-12-05, pull request #72.

### The OAuth secrets in `[secrets] required`
- Where: `apps/api/wrangler.toml`; the API tests set made-up values in `apps/api/vitest.config.ts`.
- What: `wrangler types` types the four OAuth secrets (architecture.md section 5), and a deploy fails while one isn't set on the Worker. Locally they go in `apps/api/.dev.vars` (SEC-12). Without it, `pnpm dev` warns, the Google and GitHub buttons answer 500, and demo sign-in still works.
- Added: 2026-12-03, pull request #59.

### `pnpm e2e` runs against the real app
- Where: `e2e/playwright.config.ts`; the Gate 1 script is `e2e/gate1.spec.ts`.
- What: starts the Worker on :8787 with `APP_ENV=test` and a fresh local D1 with the demo seed in `apps/api/.wrangler/e2e` (`pnpm dev`'s database stays as it is), Vite on :5173 and the runner site on :5174. Stop `pnpm dev` first.
- The script keeps every browser's `Date` fixed at the fake clock (`clock.setFixedTime`), so "Close now" sends the fake time.
- Added: 2026-12-03, pull request #58.

### `expectRowsGrowth(options): Promise<{ small: number; large: number }>`
- Where: `apps/api/test/rows.ts`, for API tests only; `apps/api/test/capacity.test.ts` shows it on the endpoints in `main`.
- What: CAP-8's test. Sends `method path(exam)` as a demo user to an exam with 150 students and 2 submissions per task, then to one with 300 and 4 (`seedLoadExam`), and throws with the request's biggest statements when D1's rows read grow faster than `growth` allows (`'linear'` or `'none'`) or when the first exam's request reads more once the second exists. `setup(db, exam)` adds your module's rows to each exam; set `clock` first.
- Added: 2026-12-03, pull request #60.

### `countRowsRead(base: Env = env): { env: Env; statements: { sql: string; rows: number }[] }`
- Where: `apps/api/test/rows.ts`, for API tests only.
- What: an `env` whose `DB` records D1's rows read for each statement. Drizzle's SELECTs run twice to read it (its `raw()` reports none); `DB.exec()` throws.
- Added: 2026-12-03, pull request #60.

### `runCron(cronEnv: Env = env): Promise<void>`
- Where: `apps/api/test/client.ts`, for API tests only.
- What: one cron run through the Worker's `scheduled` handler, as the Cron Trigger runs it: `LIMITS.jobsPerCronRun` due jobs on the clock `test.clock` set. Use `test.runJobs` to run every due job at once.
- Added: 2026-11-20, pull request #1.

### `signIn(user: DemoUser, app: Hono<AppEnv> = app): Promise<{ me: Me; cookie: string; request: (method: string, path: string, body?: unknown) => Promise<Response> }>`
- Where: `apps/api/test/client.ts`, for API tests only.
- What: signs a demo user in through `auth.demo` and returns a client. `request` sends the session cookie and the Origin header; paths omit `/api` (`request('GET', '/me')`). Throws if `auth.demo` doesn't answer 200.
- Added: 2026-11-20, pull request #1.

## Changed

### `gate1.md` steps 7 and 11 to 16
- Docs: from M2 the script runs end to end, with stand-ins where a part isn't built (`scope.md`).
- Code: these steps are `test.fixme`, each with its reason. Step 7 has no API to stand in for the exam page (student-page task 6). `recheck.next` (student-page task 7), `recheck.submit` (#46) and the review endpoints (#49, on #48) answer 501 in `main`; step 16 is M4.
- Why: a step that calls a 501 endpoint can only fail or fake its result. Each step comes back once its part is in `main`.
- Added: 2026-12-03, pull request #58.
