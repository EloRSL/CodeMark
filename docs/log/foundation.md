# Role log: foundation

What the foundation code (and the `accounts` module until 2026-12-09) adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### The look of the shared components (A24, issue #235)
- Where: `apps/web/src/components/ui/`, described in `apps/web/src/DESIGN.md`.
- What: `Card` and `PANEL` are space without a box or line, `Table` has a `muted` head row and rows in two tints without lines (`STRIPED` gives a list the same tints), `Badge` is plain text, `TestCase` shows values without quotes and `(brez izpisa)` for no output, and the dark theme block is gone. `Details` is every part that folds, and `PageProblem` stands in for a page that can't be shown or doesn't exist.
- Added: 2026-12-31; changed 2027-01-01.

### `usePageTitle(...parts)`
- Where: `apps/web/src/lib/pageTitle.ts`; every page calls it.
- What: the page's name in the browser's tab, which a screen reader says first, for example "Students · Exam 1 · CodeMark". Call it before any early return, and pass what is still loading as undefined.
- Added: 2026-12-30.

### The focus stays where the user is
- Where: `Button` in `apps/web/src/components/ui/button.tsx`, `AppFrame` in `app-header.tsx`, `leaveRow(button)` in `apps/web/src/lib/leaveRow.ts`.
- What: a `Button` that turns off while it has the focus keeps it, with `aria-disabled` instead of `disabled`, and does nothing while it is off. `AppFrame` puts the focus on the page when opening it left it nowhere. Call `leaveRow` before you remove the row of the pressed button: the row needs `data-row`, and the focus goes to the next one.
- Added: 2026-12-30.

### The languages' names, and `TestCase`'s `language` (S55)
- Where: the texts `languages.*`; `apps/web/src/components/ui/test-case.tsx`, `apps/web/src/lib/editor/testValue.tsx`.
- What: the names of the languages, the same in both translations. `testValue` colours a test's value by the task's language: a Python or JavaScript literal, an SQL input as SQL, SQL output rows cell by cell. `TestCase` says so when an SQL or JavaScript program printed nothing.
- Added: 2026-12-27.

### `NumberInput`
- Where: `apps/web/src/components/ui/number-input.tsx`.
- What: a number field that keeps what is typed and gives the page a number. Use it instead of `<Input type="number">` with `Number(event.target.value)`: the browser reports a half-typed "2." as empty, so that saved 5 for "2.5". An empty field is 0; `format` says how the number looks while nobody types. A mouse wheel takes the focus away instead of changing the number.
- Added: 2026-12-24.

### `SavedAlert` and `Table`
- Where: `apps/web/src/components/ui/alert.tsx` and `table.tsx`.
- What: `SavedAlert` is a success message that closes after 5 seconds or with its x (#196). `Table`, `Th` and `Td` are a table that scrolls sideways in its card.
- Added: 2026-12-23.

### The privacy page is a second page of the web app
- Where: `apps/web/privacy.html` (before: `public/privacy.html`), `src/privacy.ts`, `vite.config.ts` (`build.rolldownOptions.input`), `.github/CODEOWNERS`.
- What: the page of A1 "Politika zasebnosti" with the app's styles, header and saved language. It stays at `/privacy.html`, a page without React. Without JavaScript both languages show.
- Added: 2026-12-23.

### `TestCase`: one test with its input and outputs
- Where: `apps/web/src/components/ui/test-case.tsx`; the public tests of the exam page and the hidden tests on the review screen use it.
- What: the input, the actual output after a run, the expected output and why a run stopped, as `DESIGN.md` section 5 has them. Its texts are the `student.*` test keys. Never give it a hidden test on a student's screen (SEC-1).
- Added: 2026-12-22.

### Buttons next to sign-out
- Where: `HeaderSlot` in `apps/web/src/components/ui/app-header.tsx`, prop `endActions`.
- What: Puts a page's button on the right of the header, between the language switch and sign-out.
- Added: 2026-12-22.

### `EXAM_STATE_BADGE`
- Where: `apps/web/src/components/ui/badge.tsx`.
- What: the `Badge` variant of each exam state (`draft`, `scheduled`, `open`, `closed`, `released`). The exam list and the student's home page both use it, so a state looks the same on both.
- Added: 2026-12-20, pull request #175.

### `Logo({ to? })`
- Where: `apps/web/src/components/ui/app-header.tsx`.
- What: the mark and the name as a link, for a page without `AppFrame`'s header. It links to `/`; the sign-in page passes its own address with `returnTo`, so a click doesn't forget the page the user came for.
- Added: 2026-12-20, pull request #172.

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

### `AppFrame({ me, onSignedOut, children })` and `HeaderSlot({ back?, title?, actions? })`
- Where: `apps/web/src/components/ui/app-header.tsx`; `App.tsx` wraps every signed-in page in `AppFrame`.
- What: the header (logo, user, language, sign-out) and the page below it. A page puts its back link, title and buttons into the header with `HeaderSlot` (a portal), instead of drawing its own header. The sign-out mutation moved here from `App.tsx`; `onSignedOut` runs just before it forgets the user, so `App.tsx` sends them to `/sign-in` without `returnTo` (#157).
- Added: 2026-12-17, pull request #152.

### `components/ui/`: `Alert`, `Badge`, `Card`, `Checkbox`, `Dialog`, `Field`, `Input`, `Label`, `Tabs`, `Textarea`
- Where: `apps/web/src/components/ui/`, from the shadcn CLI, styled as `apps/web/src/DESIGN.md` section 5 says.
- What: `Alert` has the variants `error`, `warning` and `success`; `Badge` has `draft`, `open`, `closed` and `late`. `Button` has the design's variants and sizes (`default`, `sm`, `icon`, `icon-sm`; 44 px high on a phone). `Dialog` has no close button by default: its buttons and Esc close it.
- Added: 2026-12-17, pull request #152.

### `useSignOutGuard(guard: () => Promise<boolean>)`
- Where: `apps/web/src/components/ui/app-header.tsx`; the exam editor uses it.
- What: a page with unsaved work asks before the user signs out. Sign-out waits for `guard` and stops when it returns `false`. Signing out reloads the page, so the router's blocker never sees it. It throws outside `AppFrame`.
- Added: 2026-12-20.

## Changed

Nothing at the moment.
