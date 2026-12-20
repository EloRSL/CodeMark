# Role log: foundation

What the foundation code (and the `accounts` module until 2026-12-09) adds to the docs, and where it differs from them. Read it before you use anything from this module. Add the entries of any pull request that changes this code. Rules and format: `conventions.md` G20 and section 11.

## Added

### `GATE1_TARGET=deployed`: the Gate 1 script on the live site
- Where: `e2e/playwright.config.ts` and `e2e/gate1.spec.ts`; the command is in `gate1.md`, "On the deployment (M5)". Any other value than unset or `deployed` stops the run.
- What: runs only the Gate 1 script against `https://codemark.elorsl.workers.dev` on the real clock, without step 0 and without local servers, and prints the exam's ID. Times are checked against the server's clock (the `Date` header, then `ExamStatus.serverTime`), never the computer's.
- Added: 2026-12-17, pull request #148.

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

### `AppFrame({ me, children })` and `HeaderSlot({ back?, title?, actions? })`
- Where: `apps/web/src/components/ui/app-header.tsx`; `App.tsx` wraps every signed-in page in `AppFrame`.
- What: the header (logo, user, language, sign-out) and the page below it. A page puts its back link, title and buttons into the header with `HeaderSlot` (a portal), instead of drawing its own header. The sign-out mutation moved here from `App.tsx`.
- Added: 2026-12-17, pull request #152.

### `components/ui/`: `Alert`, `Badge`, `Card`, `Checkbox`, `Dialog`, `Field`, `Input`, `Label`, `Tabs`, `Textarea`
- Where: `apps/web/src/components/ui/`, from the shadcn CLI, styled as `apps/web/src/DESIGN.md` section 5 says.
- What: `Alert` has the variants `error`, `warning` and `success`; `Badge` has `draft`, `open`, `closed` and `late`. `Button` has the design's variants and sizes (`default`, `sm`, `icon`, `icon-sm`; 44 px high on a phone). `Dialog` has no close button by default: its buttons and Esc close it.
- Added: 2026-12-17, pull request #152.

### `Logo`, `LanguageSwitch({ segmented? })` and `PYTHON_COLOURS`
- Where: `Logo` in `apps/web/src/components/ui/app-header.tsx`, `LanguageSwitch` in `apps/web/src/modules/accounts/LanguageSwitch.tsx`, `PYTHON_COLOURS` in `apps/web/src/lib/editor/pythonColours.ts`.
- What: `Logo` is now exported, for pages without the header (sign-in). `segmented` gives the switch the sign-in page's look: both language names in a box, the chosen one on white. `PYTHON_COLOURS` are the editor's syntax colours in a file of their own, so code shown outside CodeMirror (the sign-in demo) uses the same colours without loading it.
- `SignInDemo` (`apps/web/src/modules/accounts/SignInDemo.tsx`), the editor demo on the sign-in page, is hidden below 1024 px and shows only its last frame when `navigator.webdriver` is set, so e2e screenshots don't change from run to run. It runs also with reduced motion, as `DESIGN.md` section 8 says.
- Added: 2026-12-20, pull request #172.

### `EXAM_STATE_BADGE`
- Where: `apps/web/src/components/ui/badge.tsx`.
- What: the `Badge` variant of each exam state (`draft`, `scheduled`, `open`, `closed`, `released`). The exam list and the student's home page both use it, so a state looks the same on both.
- Added: 2026-12-20, pull request #175.

## Changed

### Fonts and colours of the web app
- Docs: `DESIGN.md` sections 2 and 3, `architecture.md` section 2.
- Code: `index.css` has the design's colour tokens (`primary-hover`, `warning`, `warning-bg`, `destructive-bg`, `disabled-foreground`) and the fonts Figtree and IBM Plex Mono instead of Geist. Icons are Phosphor (`@phosphor-icons/react`), not lucide, as in the design; `lucide-react` is removed and `components.json` has `iconLibrary` phosphor, so the shadcn CLI installs Phosphor icons. The editor colours Python code with `@codemirror/language` and `@lezer/highlight`; Rok allowed new packages in #150.
- Added: 2026-12-17, pull request #152.
