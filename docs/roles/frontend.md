# Frontend: lukaazman and butarca, with tzuntar's help

**Goal:** one clear, consistent design on every screen, with every feature of the server reachable from it.

You do the frontend. lukaazman designs each screen, writes its code, with what it needs from the server, and opens its pull request. butarca takes the whole pull request over: runs the reviews, fixes what they find, tries the screen, decides when it is ready and merges it. Every new screen and every new frontend feature goes this way; the steps are in `docs/review.md` section 5.

**Read before your first task, and later only what a task needs:** `apps/web/src/DESIGN.md` (how every screen looks, with the link to the design in Figma), `conventions.md`, `glossary.md`, `review.md` (sections 4 to 6), `flows.md`, `gate1.md`, `architecture.md` (SEC-1, SEC-6, SEC-7 and SEC-9), `internal-interfaces.md` section 5, the `api.md` rows and `types.md` shapes your screen uses, and the role log of every module your screen shows.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Web | `apps/web/src/` with its tests, the translations (`src/i18n/`), the shared components (`src/components/ui/`) and the description of the design (`src/DESIGN.md`) included; `apps/web/index.html`, `apps/web/public/` and `apps/web/privacy.html` (Rok approves it, because Google's sign-in depends on it) |
| Not yours | `apps/web/src/lib/runner/`, and `checkSubmission.ts` and `runHiddenTestCheck.ts` in `apps/web/src/modules/submissions/`: the code around student programs and the hidden-test check is the backend team's |

## Working with the backend team

The screens and the server always disagree somewhere. When they do:

- **The server does something other than `api.md` says:** open an issue that says which endpoint, what you sent and what came back, and assign it to the module's owner (`conventions.md` section 6).
- **A screen or a new frontend feature of the design needs something from the server** (a missing sort, a wrong error code, a field, an endpoint): lukaazman builds it in the same pull request, with the tests `backend.md` asks for and nothing its "MUST NOT" forbids. A contract change comes first: write it, ask Rok, and build on it meanwhile (`conventions.md` section 2). butarca reviews the server part with the rest, and timursic2 or bjaksic84 approves its files, checking only that nothing of theirs breaks (`review.md` section 6).
- **timursic2 or bjaksic84 already has it as a task** (`backend.md`, or an issue): it stays theirs, like everything on the server that no screen needs. Its contract is enough to start the screen.
- **A backend pull request changes a file in `apps/web/`** (a translation, for example): butarca approves it, as `review.md` section 6 says.

## Tasks of lukaazman

1. The screens of the two items whose server side is done, by 2027-01-03, S49 first:
   - S49: the review screen says that other students handed in the same code for the task, and names the first of them (`identical` and `identicalTo`, `api.md` #28 rule 7). It says that the code is the same, never that someone copied it.
   - S47: while the exam is closed, the student's page says for each task whether it is already graded (`grading` in `review.myResults`, `api.md` #33 rule 1), without any points.
2. The fixes on the screens that the team test and Gate 2 need, together with butarca.
3. With tzuntar, the part of the presentation about the design decisions and possible new features.

When the look of a screen changes, `apps/web/src/DESIGN.md` changes in the same pull request.

## Tasks of butarca

1. Every pull request of lukaazman, within one working day, as `review.md` section 5 says. This comes before every other task.
2. The open boxes of issues #193 (two rare cases where the editor can still lose a change) and #228 (JavaScript's indentation), by 2027-01-03.
3. Try the whole app after each merge that changes a screen: one exam from the create form to the results, as the professor and as a student, in both languages. What breaks goes on the list of its screen or module, as `review.md` section 3, step 2 says: yours when it is in `apps/web/`, the module owner's when it is on the server.
4. The live demo in the presentation, and a screen recording of it at the rehearsal on 2027-01-04, in case something breaks on the day.

## Where tzuntar helps

tzuntar has no tasks of their own with a date, except a part of the presentation (lukaazman's task 3). They help where it is needed:

- **Design.** Questions about the design that come up while the screens are built. lukaazman decides how it looks.
- **Reviews.** When nobody on a `.github/CODEOWNERS` line can review within a working day, or when butarca has more than two screens waiting. Rok, or the one who can't keep up, asks tzuntar. The review follows the same section of `review.md` as the person they step in for. GitHub doesn't count this approval on files with another name on their line, so Rok merges those (`conventions.md` section 12, step 5).

## A redesign changes how a screen looks, never what it does

- Every test of the screen still passes. When one fails because a text or a role moved, change how the test finds it, never what it checks. The Gate 1 script (`e2e/gate1.spec.ts`) changes in the same pull request as the screen it uses.
- These stay on their screens, because a rule needs them:
  - the student exam page: "Don't write your name in your code", the note that public tests don't decide the grade, the confirmation before **Submit for grading**, the receipt (ID, time, SHA-256, late or not), the warnings for unsubmitted code and for a late submit, and the banner of a changed task;
  - the review screen: the hidden-test check at the top of both pages, which runs on while the professor moves between submissions, the AI status panel, the quoted lines, every flag of a score, and the not-ready counts of the Release button;
  - the results page: "Suggested by AI, confirmed by your professor";
  - everywhere: the Demo banner, the language switch and the link to the privacy page on the sign-in page.
- Every screen works with the keyboard alone, at 375 pixels wide, and with the longer of the two languages.

## Tests you write

- Each new screen: its normal case, an empty list, a failed request, and every error code its endpoint can return, as text next to the field or the button it belongs to.
- A list shows at least two items that differ in every field (`review.md` section 4, Tests).
- Whatever is kept in the browser: saved code comes back after a reload and only for its own exam and task; a full or blocked `localStorage` says so and never stops the typing.
- Whatever two people can decide at once, such as late work: a decision someone else already took, and a released exam.

## MUST NOT

- Define a shape or a path by hand: both come from `packages/contracts` (G2).
- Show a student a suggestion, a quote, the output of a hidden test or a score before the release (SEC-1).
- Decide in the browser whether a submission is late. The server decides; the page only warns.
- Run student code anywhere but through `useRunner` (G13), or show it other than as text in CodeMirror (SEC-9).
- Use `dangerouslySetInnerHTML`, or load a font, a script or a picture from another site.
- Merge a new dependency without Rok's approval (G16). You don't have to ask first: add it and its line in the stack table in your pull request, and he approves both there. shadcn/ui components are fine.

## Done when

A professor and a student get through the Gate 1 script in the new design, in both languages, every item of `scope.md` with a screen can be reached from the app, and no open issue about `apps/web/` breaks an exam.
