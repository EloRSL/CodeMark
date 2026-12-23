# Frontend: lukaazman and butarca, with tzuntar's help

**Goal:** one clear, consistent design on every screen, with every feature of the server reachable from it.

Since 2026-12-16 you do the frontend. While no screen waits for a review, butarca also takes single tasks from the backend team. lukaazman finishes the design, then writes the code of each screen, with what it needs from the server, and opens its pull request. butarca takes the whole pull request over: runs the reviews, fixes what they find, tries the screen, decides when it is ready and merges it. Every new screen and every new frontend feature goes this way; the steps are in `docs/review.md` section 5.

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

## Tasks of lukaazman, in order

### By 2026-12-20

1. By 2026-12-19, finish the design of every screen: the ones that exist, the missing ones in task 4, and the Part 2 screens in task 5. `apps/web/src/DESIGN.md` has its link and describes it, so butarca and both agents can compare each screen with it. When the look changes, change that file in the same pull request. The design is finished when:
   - every screen has its normal state, its empty state, loading, an error, and the longest text in both languages;
   - every screen is drawn for a computer, and `DESIGN.md` says how it looks on a phone (375 pixels wide);
   - `DESIGN.md` has the exact values of the shared parts: colours, type, spacing, buttons, fields, tables, messages and dialogs;
   - the link opens for the whole team without asking for access;
   - Rok has seen it and said yes. He answers the same day. After that the look changes only for a problem found while building.

   Don't wait for the last screen before you write code: `DESIGN.md` already describes the shared parts, so start task 2 now, and give tzuntar screens to draw meanwhile.

### By 2026-12-26

2. The shared parts first, by 2026-12-20: colours, type, spacing and the `src/components/ui/` components, then the app's frame (header, navigation, language switch, Demo banner, error and loading states). Later screens only use them, so butarca reviews these before anything else. Don't wait for the merge: start the next screen from this branch.
3. The screens of the Core items, one pull request each, in the order an exam goes, up to the exam editor by 2026-12-23: sign-in and the two home pages, the exam list with the create form, the exam editor with its settings (issue #127 is the checklist for the list and the editor; give the saving and each section of the page a file of its own, because most pull requests that waited for each other changed `ExamPage.tsx`), the student exam page (its checklist is in issue #133), the review screen with one submission's page, and the results page. The members page comes last. Steps 3, 4 and 10 of the Gate 1 script still call the API instead of a screen (`// stand-in` in `e2e/gate1.spec.ts`). The editor can already do step 3, and the exam page already shows the join code of step 4; the exam's state and a status poll are still missing on it. The pull requests of these two screens replace the three stand-ins.

### By 2026-12-30

4. The Part 1 screens that don't exist yet, one pull request each. Their contracts are all in `api.md`, so build them without waiting for the endpoints of S3, S10 and S31. Issue #133 says what the late decisions and the class list must do for a student:
   - the live submissions list with the late decisions (S31). It comes first, because without it the professor can't accept late work in the app; its endpoint comes by 2026-12-20;
   - saving the editor's code in the browser every 5 seconds, under the key `exam:{examId}:task:{taskId}:{userId}`, removed once the student finishes (S14, S53);
   - uploading or dropping a `.txt` file, which asks before it replaces code (S13);
   - where each score came from (the AI, the tests or the professor), and its history (S35);
   - the class list's upload form (S3);
   - trying the AI grading on sample code from the preview (S10);
   - the exam page of a practice exam: no countdown, never late, never graded (S11).

### By 2027-01-03

5. The screens of S44, S45 and S46 (`scope.md`): which runner does the hidden-test check (S44), the AI's drafts of a rubric and tests (S45), and the warning when suggestions disagree (S46). S47 to S52 come after everything above, or while it waits for someone.

## Tasks of butarca, in order

1. Every pull request of lukaazman, within one working day, as `review.md` section 5 says. This comes before every other task.
2. By 2026-12-20, while lukaazman finishes the design: issue #110 in one pull request. What isn't finished when lukaazman starts the new exam editor goes into that screen's pull request. From then on you fix a screen's older bugs when you take its pull request over, not in pull requests of their own: issue #127 is the checklist for the exam list and the exam editor, issue #133 the one for the student's screens. Tell lukaazman which screen you are fixing, so the two of you never change the same one at once.
3. Try the whole app after each merge that changes a screen: one exam from the create form to the results, as the professor and as a student, in both languages. What breaks goes on the list of its screen or module, as `review.md` section 3, step 2 says: yours when it is in `apps/web/`, the module owner's when it is on the server.
4. By 2026-12-20, give timursic2 access to the server that runs the sandbox (S44), in an account that reaches nothing else on it. Agree the rest with timursic2 directly: its address and its accounts never go in the repository, an issue or a pull request (SEC-14).
5. By 2026-12-23, the Gate 1 script on the deployment (issue #137; `gate1.md`, "On the deployment"), taken over from bjaksic84, because you know every screen it uses: `GATE1_TARGET=deployed` runs `e2e/gate1.spec.ts` against the deployed app, on the real clock and the real AI, with the waits and the checks that section names. Nothing in `e2e/` supports it yet. Turn step 16 (the CSV) on as well. When it works, run it once on the deployment, also if the AI fake is still on. Run it again with the real AI on 2026-12-28, so that Rok's run on 2026-12-30 has no surprises.
6. By 2026-12-30, `grading.trial` (S10, `api.md` #26, issue #138), taken over from timursic2, because you built the preview it belongs to. Review it as `review.md` section 1 says; timursic2 or bjaksic84 approves it.

A waiting screen always comes before tasks 5 and 6. If the screens leave you no time for them, tell Rok, and they go back to the backend team.

## Where tzuntar helps

tzuntar has no tasks of their own with a date, except making the AI's answers valid more often (issue #91). They help where it is needed:

- **Design.** Until 2026-12-19, the screens lukaazman hands over, in the same style: best the missing ones (task 4) and those of Part 2 (task 5), so lukaazman can finish the existing ones. After that, questions about the design that come up while the screens are built. lukaazman decides how it looks.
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
- S13 and S14: the question before code is replaced; saved code comes back after a reload and only for its own exam and task; a full or blocked `localStorage` says so and never stops the typing.
- S31: accepting and rejecting, a decision someone else already took, and a released exam.

## MUST NOT

- Define a shape or a path by hand: both come from `packages/contracts` (G2).
- Show a student a suggestion, a quote, the output of a hidden test or a score before the release (SEC-1).
- Decide in the browser whether a submission is late. The server decides; the page only warns.
- Run student code anywhere but through `useRunner` (G13), or show it other than as text in CodeMirror (SEC-9).
- Use `dangerouslySetInnerHTML`, or load a font, a script or a picture from another site.
- Merge a new dependency without Rok's approval (G16). You don't have to ask first: add it and its line in the stack table in your pull request, and he approves both there. shadcn/ui components are fine.

## Done when

A professor and a student get through the Gate 1 script in the new design, in both languages, every item of `scope.md` with a screen can be reached from the app, and no open issue about `apps/web/` breaks an exam.
