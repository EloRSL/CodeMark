# Reviews

How a pull request is reviewed before it reaches `main`. Whoever runs the reviews also fixes what they find: the author of a backend pull request, and butarca for lukaazman's screens. `AGENTS.md` sends every agent here. Follow only the sections of your pull request:

| Pull request | Follow |
| --- | --- |
| A screen or another frontend feature by lukaazman, with what it needs from the server | section 5: lukaazman opens it, butarca reviews it, fixes it and merges it |
| A fix by butarca | butarca: sections 1 and 3. lukaazman: only steps 1, 4 and 5 of section 2, because lukaazman's time goes into the screens |
| A server task by butarca (`grading.trial`) | butarca: sections 1 and 3. timursic2 or bjaksic84: section 2 |
| Anything by timursic2 or bjaksic84 | the author: sections 1 and 3. The other one: section 2 |
| Anything by EloRSL or tzuntar | the author: sections 1 and 3 |
| One by someone outside your team that changed your team's files | section 6 |

## 1. Before you open a pull request (the author)

One exception: a draft that holds only a contract change (`conventions.md` section 2) is opened before any of this. Before it asks Rok for a review, a new session checks the contract:

- each new or changed shape passes the checks it meets later, such as the schema of the endpoint that stores it;
- a search of the whole repository finds no ADR, doc or `schema.ts` line that still says otherwise;
- it follows the answers to the open questions about the same code;
- each "done when" step works in order with the AI fake, every save and error in it included;
- each limit fits what the other side can return or wait for (an AI's `max_tokens`, a time limit).

Its `Reviews:` line says `contract only, the rest before it is ready`. Do this section before you mark it ready, and then correct the line; lukaazman goes on with section 5 instead.

1. Start a new session for the review, not the one that wrote the code. A session that wrote the code believes in its own choices.
2. Run the reviews the changed files call for. A pull request with only `docs/`, `README.md` or `AGENTS.md` changes gets no agents: search the whole repository for every name, number and path it renames or moves. One with only `package.json` files and `pnpm-lock.yaml` gets no agents either: read the changelog between the two versions, check that each package is the real one, that the lockfile changes only those packages and adds no install script, and that a new package is named in the docs. A small fix gets only `/code-review high`. It is small when it repairs something that already exists, in one screen or module, with at most about 30 changed lines outside the tests. It is never small when it touches a contract, a migration, what a student receives (SEC-1), code that runs student programs, or anything the `/differential-review` line below names, or when the command in the `/security-review` line prints a file name. Every other pull request:
   - `/code-review high`, `/ponytail:ponytail-review` and `/pr-review-toolkit:review-pr tests` (only `tests` when it changes only test files);
   - `/pr-review-toolkit:review-pr errors` when the diff adds or removes error handling: `catch`, `try`, `throw`, `fetch`, `useQuery`, `useMutation`, a time limit or `AbortSignal`, a `??` or `||` fallback, or a retry;
   - `/security-review` when it changes anything outside `apps/web/src/modules/`, `apps/web/src/components/`, `apps/web/src/i18n/`, `docs/log/` and test files, or when this prints a file name: `git diff origin/main... --name-only -i -G "innerHTML|eval\(|new Function|window\.open|href=\{|postMessage|localStorage|sessionStorage|fetch\(|markdown"`;
   - `/differential-review:differential-review` too when it touches sign-in, sessions, access rules, secrets, the hidden-test check (`HiddenTestCheck` included), the runner site or the server sandbox.
3. Go through the checklist (section 4) on your diff.
4. Fix what the reviews find. A finding counts only with a concrete case: this input or this order of events gives this wrong result. Drop what you can't confirm.
5. Try the change once: your agent starts the app and gives you the steps, as in section 2, step 4.
6. Open the pull request. The description's `Reviews:` line names the reviews you ran and every finding you didn't fix, with why. Then post the report as a comment: each finding, where it was and what you did about it. The description becomes the commit message on `main`, so the report doesn't go there. If the pull request changes the server code of more than one module, ask Rok for a review too (`gh pr edit <N> --add-reviewer EloRSL`).

## 2. Reviewing someone's pull request (the reviewer)

Do it before your own tasks, and within one working day at the latest: until you do, nobody else can let this pull request in.

The reviewer does what the author can't do for themselves: compares the change with the task, looks at it with fresh eyes, and tries it. timursic2 and bjaksic84 review each other's pull requests whole. Rok does each step below only for the files `.github/CODEOWNERS` gives him.

1. Check first: CI passes on the pull request's newest commit, the Mutation workflow's `changed-lines` job included (it may say skipped), and the author's report comment is there. If not, ask for that in a review with "Request changes" and stop.
2. In a new session, compare the change with its task: read the task in the author's role file and the `api.md` rows and `flows.md` steps it names. Is every part there? Is anything there the task doesn't ask for? Is every stand-in it replaces gone (search for `stand-in` in `e2e/gate1.spec.ts` and `shortcut:` in the code)?
3. Go through the checklist (section 4) on the diff once. This is a quick read against a list of mistakes we kept making, and it's worth a second look because those mistakes kept getting past their authors. Don't run the review commands from section 1, step 2 (`/code-review`, ponytail, `/pr-review-toolkit`, `/security-review`, `differential-review`) again: they are slow and costly, and run a second time they mostly find what the author already fixed. Then read the author's report and point out any finding that was dropped without a good reason.
4. Let the person you work for try it:
   - Open the branch in a separate worktree, so their own work stays as it is. Ask them to stop their own `pnpm dev`, then run `pnpm install`, `pnpm db:reset` and `pnpm dev`, and tell them when the app is open at `http://localhost:5173`.
   - Write a short list of what to try, from the task and the docs rather than only from the report, so they don't just repeat what the author tried. For each step: which demo account to sign in with, where to click, what to type and what they should see. Include at least one thing that should fail and the message they should see then. Plain words, no code.
   - Ask them to tell you what they saw at each step. What doesn't match is a finding.
   - If there's nothing to see in the app yet (a server change whose screen comes later), say so, and that the approval then rests on the report and the tests.
5. Post the review. Each finding says where it is, what goes wrong in a concrete case, and the fix. Choose "Request changes" only for what must not reach `main`: a wrong result, lost data, a broken rule, a missing part of the task, or a fix without its test. With anything smaller, approve and list it: whoever merges deals with it in section 3, and you don't have to look again. To add something later, write a new comment or review instead of editing this one: an edited review keeps its old time, so the check before merging (section 3) doesn't see the edit.
6. When the author pushes again, check only what changed, and whether each thing you asked for is done.

## 3. Before you merge (whoever merges)

butarca does this for lukaazman's pull requests, everyone else for their own, on the day it is approved. If the author isn't there, whoever approved it may do this section and merge. Do it when the person you work for wants to merge, or when GitHub shows "Ask your AI to check this pull request before merging". The agent does all of it, the issues included, so nobody has to think of an issue at any other time.

1. Read all of the pull request: the description, every review with the files attached to it, every comment and every inline comment (`gh pr view <N> --comments` leaves the inline ones out; read them with `gh api --paginate repos/EloRSL/CodeMark/pulls/<N>/comments`). List every question nobody answered, everything someone agreed to do later, and every point of a review that nobody fixed, whoever wrote it.
2. Deal with each one, in the first way that fits:
   - **It's settled.** The question has an answer on the pull request, the work is done in it, the person it was promised to wrote there that it isn't needed, or an issue that links this pull request already holds it (open, or closed with its answer). A talk in chat or in person doesn't count until one of them writes it on the pull request.
   - **Fix it now,** with its test, when it takes a few lines in files this pull request already changes. The push needs no new approval.
   - **Drop it** when nobody who uses the app would ever notice it. Never drop a wrong result, lost data, a security problem or something a person asked for.
   - **Add it to an open issue** about the same screen or module, as one more checkbox in its description (`gh issue list --limit 100 --json number,title,body`, then `gh issue edit <N> --body-file <file>`). It says what goes wrong, where (file and function), and links this pull request.
   - **Open a new issue** only when no open one fits. Name it after the screen or module, so the next point has a place to go. Its description says who does it, by when, what it needs first if it can't start now, when it closes, and the activity for its branch (a follow-up uses the activity of the feature it fixes). Assign it to whoever has to act, also when that isn't the person you work for.

   A question nobody answered is the exception: it always gets an issue of its own, labelled `question` and assigned to whoever asked and whoever should answer. When something about an issue changes, change its description. Never write its status in a comment.
3. Bring the issues up to date: those the description names, and every open one about the screens or modules this pull request changes. Tick the boxes it finishes. When no box stays open, the description says `Closes #<N>.`, and GitHub closes the issue at the merge. Otherwise it says `Part of #<N>.`, because `Closes` would close the open points too.
4. Tell the person you work for what you fixed, dropped and added, and which open issues are assigned to them (`gh issue list --assignee "@me"`). Close those whose boxes are all ticked and that no open pull request closes.
5. Comment `Checked before merging:` and one short sentence for each item: that it's fixed, dropped and why, the issue that holds it, or where on the pull request it was settled. With no items, write `Checked before merging: nothing was open`. GitHub allows the merge only while this comment is the last thing anyone wrote on the pull request, so write it last, and start again from step 1 if someone writes after it.

## 4. The checklist

The mistakes our reviews kept finding. Check every item that applies to the diff. Rok adds an item when a bug reaches `main` that the list would have caught.

**Failures**

- Failures are loud (G21): no empty `catch`, no `.catch(() => undefined)` where a user or the log needs to know, no empty or made-up value when the code can't do its job, and a `LIMITS` time limit on every wait.
- When a shared function replaces a stand-in, every guard around it is checked again: a skip the new function now covers can only mean broken data, so it throws (G21).
- Student code can change every global in its worker (`js.performance.now`, `Array.prototype.map`). A reply it breaks counts as that input's crash, never as an error that stops the check for the whole class, and no submission can make the same batch fail on every visit.
- A resend loop waits between tries from a `LIMITS` list (back-to-back tries fail together while offline).

**Data and load**

- A request about an exam reads rows that grow at most linearly with it and never another exam's; one student's request doesn't grow with the class at all (CAP-8). A request about a fixed-size batch doesn't grow with the class either. Each new endpoint that reads an exam has its `expectRowsGrowth` test, and its `setup` fills every table the query joins.
- A write never decides from a value the request read earlier when another request can change it in between: the statement decides it itself (a `CASE`, a join, a `WHERE` on the old value). A test forces the order with a `Proxy` over `db`, for a row that already existed at the read too.
- A swap to a shared query keeps the stand-in's narrower filter (pass the student).
- Frequent requests never read `draft` or `snapshot` (CAP-5).

**Security**

- Input from users goes through the contract's schema, every SQL value is bound (Drizzle or `sql` template parameters, never string building), and access goes through the endpoint's rule in `api.md`.
- Student responses carry no hidden test data (SEC-1, `expectNoHiddenData`).
- Text a student chooses (code, stderr, an exception name) goes into an AI prompt only inside the marked code, with chat control tokens (`<|`) broken up.

**Screens and texts**

- Shapes and paths come from `packages/contracts` (`endpoints[...]`), never typed out by hand.
- Every new text a user sees is in both locale files, messages from libraries such as zod included (S25), and a key the change leaves unused is deleted from both.
- A form field enforces its contract's limits (`maxLength`, `min`, `max`), so a too-long value shows its error next to the field.
- A translated error says what is wrong and the limit, like the message it replaces (an empty field is "required", not "too small"), and names things as the screen's labels do. A mapper's fallback is a general text, and its tests take the issues from the contract's real `safeParse`.
- A screen that hides a result when its input changes (a new task version, a refetch on focus) says so and never just goes blank. A check by object reference holds across react-query refetches only while the data is unchanged.
- A result shows every flag the docs say it shows (a receipt's `late`).

**Tests**

- Every test that guards a fix fails on the old code: break the line it protects and run it.
- An endpoint that returns a list, and a request body built from a list, has a test with at least two items that differ in every field, where ID order isn't the result order. A fake uses each item's own data, and the whole result or body is checked. Each request in a loop also has a test where it fails.
- Stryker doesn't mutate `.tsx` screens in `modules`, so a screen's tests must fail on a swapped row (which result goes with which item), on a second run (the old error and results cleared) and on a note that must be absent.
- A mocked clock or counter follows the event it measures (advance it inside the mocked call), not the number of reads.
- A text built for a machine (a prompt, a message) is tested by its parts' places and by parsing the shape it shows, not only by words it contains.
- The Mutation workflow's `changed-lines` job passes, and a line the diff makes unreachable or newly risky still has a test that fails without it.

**Stand-ins, logs and size**

- A stand-in or workaround has a `shortcut:` comment naming its limit and what replaces it.
- A pull request that replaces a stand-in removes it with every comment about it, and each Gate 1 check it adds fails on a wrong value (a time, a name), not only on missing text.
- The role log has entries only for what others use or a real difference from the docs (G20).
- The description closes the issue the pull request finishes ("Closes #N."), and only that one: with a box still open it says "Part of #N."
- No code the docs and the task don't ask for: dead code, unused options, a helper the repository already has.

## 5. A screen or another frontend feature (lukaazman, then butarca)

### lukaazman opens it

1. Build one screen or one feature on its own branch, with what it needs from the server and the tests of both, and see it work once in the app in both languages. If it needs a new or changed contract, start with that, as a draft (`conventions.md` section 2, and the contract check in section 1). Your agent runs `pnpm typecheck`, `pnpm lint` and `pnpm test`. You don't run the reviews of section 1.
2. Open the pull request, or mark the draft ready. The `Reviews:` line says `butarca, after opening`. Below the description, in a comment, say which screen of the design it builds and anything you left out on purpose.
3. From then on the branch is butarca's: don't push to it. Start the next screen at once, on a new branch from `main`, or from this one if it needs its code (`conventions.md` section 12, "Nobody waits"), and answer butarca's questions about the design the same day.

### butarca takes it over, within one working day

1. Check the branch out in a separate worktree (`gh pr checkout <N>` there), in a new session.
2. Run the reviews of section 1, step 2, and go through the checklist (section 4), on the whole pull request, the server code included.
3. Compare the screen with its task in `roles/frontend.md`, every point of its open issues, its item in `scope.md`, the `api.md` rows it calls, and the design, as `apps/web/src/DESIGN.md` section 10 says: every state the design shows, and everything `roles/frontend.md` says a redesign must keep.
4. Try it, as in section 2, step 4.
5. Fix everything you found, on the same branch. A finding counts only with a concrete case. If the fix is a decision about the design, ask lukaazman on the pull request instead of deciding it. A mistake in the pull request's own server code is yours to fix too; for server code that is already on `main`, see "Working with the backend team" in `roles/frontend.md`.
6. Nobody else checks your fixes, so a new session does: it runs `/code-review high` on only the commits after lukaazman's last one. Then try again what the fixes changed.
7. You decide when it's ready, with CI green on the newest commit. Write the result in the `Reviews:` line (the reviews you ran, and any finding you didn't fix, with why), and approve with the report as the review's text: each finding, where it was and what you did about it.
8. If it changes the server code of more than one module, ask Rok for a review too, as in section 1, step 6. Once every approval GitHub asks for is there (for server files, timursic2's or bjaksic84's, as section 6 says), do section 3 and merge.

## 6. Someone outside your team changed your files

GitHub asks for your review because a pull request of the other team or of Rok changes files `.github/CODEOWNERS` gives your team. Their side reviews all of it, so you answer only one question: does this break something on your side? Do it within one working day; it should take minutes.

1. Read only the changes in your team's files, and look for what uses them: callers, tests, other screens or endpoints, and what the role logs and the docs promise about them.
2. Don't run the reviews of section 1 or the checklist, and don't try the app, unless that is the only way to tell whether something of yours breaks.
3. Approve, or choose "Request changes" with the concrete case: what your side does, what the change makes of it, and the fix. How the rest is built, or how you would have written it, isn't yours to review here. A bug you happen to see outside your files goes in a comment and doesn't hold the approval.
