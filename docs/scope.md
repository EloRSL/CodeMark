# Scope

Part 1 is the basic platform. Its tasks are in Python only, and no student code runs on our server: the server stores data, checks results and calls the AI.

Part 2 adds a server sandbox for the hidden tests, AI drafts of rubrics and tests, more reliable grading, and tasks in SQL and JavaScript. Since 2026-12-16 it is built next to what is left of Part 1, by two teams (`conventions.md` section 4): the backend team builds the server side of both parts, and the frontend team every screen, with what the design still needs from the server. Everything is handed in on 2027-01-05, and both parts are used only with demo and test users.

Rules for this file:

- **SC-1.** Build only the items in the tables under "Part 1 items" and "Part 2 items" below. Every pull request names the scope IDs it implements.
- **SC-2.** Core items come first. When yours waits for something, take any other item, Core or not. Fixes that a gate needs come before everything else.
- **SC-3.** MUST NOT build anything from the "Not in the hand-in" list, not even partly or behind a flag. If a task seems to need one, stop and ask Rok.
- **SC-4.** A new idea goes to Rok, who adds it to "Part 2 items" or leaves it for Part 3.
- **SC-5.** After M1, a change the course professor asks for goes in only if the course professor takes out something of a similar size; otherwise it goes to Part 3. Rok writes each change down with its effect on the dates.
- **SC-6.** A Part 2 item that needs a new endpoint, type or table starts with that contract, which whoever builds the item writes and Rok approves (`conventions.md` section 2). New work has no fixed last day: we keep developing until we agree in the team chat to stop, and Rok has the final say. What isn't in `main` by then isn't in the hand-in.

## Milestones

| # | Milestone | Done when | Activities | Date |
| --- | --- | --- | --- | --- |
| M1 | Start | The repository, demo sign-in and the deployment work. The limits test on the deployed free Worker has passed. `stateOf` and the AI fake exist. | A11, A12, A13 | 2026-11-29 |
| M2 | Connected | The Gate 1 script (`docs/gate1.md`) runs end to end as an automated test, with stand-ins where a part isn't built yet. | A21 | 2026-12-06 |
| M3 | Core | Every Core item works with the real parts, and the Gate 1 script passes with the AI fake. | A22, A23 | 2026-12-15 |
| M4 | Part 1's server side | The server side of every Part 1 item is done, and the new design is finished. | A24 | 2026-12-23 |
| M5 | Gate 1 | The Gate 1 script runs on the deployed platform with the real AI. | A25 | 2026-12-30 |
| M6 | Gate 2 and hand-in | Every screen is in the new design, and Part 2 works and is handed in: the server sandbox gives the same results as the browser runner on the shared cases and runs the hidden-test check, the AI drafts rubrics and tests, and repeated grading warns when its suggestions disagree. | A24, A31, A32, A33, A34 | 2027-01-05 |

The activities (A) are those of the project plan. A0, project management, runs the whole time and ends with the final report. From M4 on, the two teams work side by side: nobody waits for the other team's part of a milestone. The screens of the Core items are in the new design by M5, but Gate 1 doesn't wait for them: it runs with the screens that are in `main`. Only 31 December and 1 January are off, for everyone. bjaksic84 has little time from 27 to 30 December, so nothing of his is due then.

A scope item belongs to the activity of the milestone in its "By" column. At M3, the items under "The professor sets up an exam", "Students take the exam" and "Changes to the exam", and the accounts items, are A22; the items under "Hidden tests", "Grading after the deadline", "The professor reviews" and "Students see their results" are A23. The M3 parts of S40 and S43 (the full demo data and the Gate 1 script with the real parts) are both A22 and A23, because they test the work of both.

| Activity | Dates | Delivers |
| --- | --- | --- |
| A11 Requirements and scope | 2026-11-03 to 2026-11-10 | the scope and the three-part plan (this file) |
| A12 Architecture and interfaces | 2026-11-11 to 2026-11-19 | `architecture.md` and the ADRs, `api.md`, `types.md` and `conventions.md` |
| A13 Project setup and foundations | 2026-11-20 to 2026-11-27 | the repository with CI and deployment, the limits test report (`architecture.md` section 4) |
| A21 Connected system with stand-ins | 2026-11-30 to 2026-12-04 | `e2e/gate1.spec.ts` |
| A22 Exam setup and taking the exam | 2026-12-07 to 2026-12-15 | the working exam setup and exam page |
| A23 Grading, review and results | 2026-12-07 to 2026-12-15 | the working grading, review and results |
| A24 Finishing Part 1 | 2026-12-16 to 2026-12-30 | by M4, Part 1's server side, `docs/ai-quality.md` and the finished design; by 2026-12-30, every Part 1 screen in the new design |
| A25 Gate 1 | 2026-12-28 to 2026-12-30 | the Gate 1 run on the deployment |
| A31 Server sandbox | 2026-12-16 to 2027-01-03 | the sandbox for the hidden tests |
| A32 AI help with exam setup | 2026-12-16 to 2027-01-03 | AI drafts of rubrics and tests |
| A33 More reliable grading and the other Part 2 features | 2026-12-16 to 2027-01-03 | repeated grading and the Part 2 features |
| A34 Gate 2 and hand-in | 2027-01-04 to 2027-01-05 | everything in "What we hand in" |

### Who finishes what by when

**Only two dates are fixed:** the Gate 1 run on 2026-12-30 and the hand-in on 2027-01-05. Every other date is a target that keeps the order. The tasks at the top matter most, so when one takes longer, the rest moves and nobody works at night for a target. Tell Rok when yours moves, so he can shift a task to someone with time. Nothing is due on 2026-12-17, because of other courses.

The milestones M4 to M6 now only group the work. The role files have the details of each task.

| Target | lukaazman | butarca | timursic2 | bjaksic84 | EloRSL |
| --- | --- | --- | --- | --- | --- |
| Sun 2026-12-20 | the design of every screen by Sat 2026-12-19, with help from tzuntar; the shared parts and the app's frame | issue #110; access to the sandbox's server for timursic2 | the `AI` binding (issue #91), issue #122 | `submissions.lateDecision` with issue #132 | the design approved |
| Wed 2026-12-23 | sign-in, the home pages, the exam list and the exam editor, with the checklist in issue #127 | each screen reviewed, fixed and merged, here and in every row below; the Gate 1 script for the deployment, tried once (issue #137) | `docs/ai-quality.md`, the CPU measurements | `exams.classList`, the late-submission test, the contracts of S44, S45 and S46 | Workers AI switched on; the three contracts approved; the checkpoint on the screens ("What can go wrong") |
| Sat 2026-12-26 | the student exam page with issue #133, the review screen, the results and the members page | the screens | the sandbox program on its server | S45, the API side of S44, and S46 begun | nothing due |
| **Wed 2026-12-30** | the missing Part 1 screens, with the checklist in issue #133 | the screens; `grading.trial` (issue #138) | S44, the demo seed (issue #91) | nothing due | **the Gate 1 run**, in the morning, recorded |
| Sat 2027-01-02 | everyone: the team test (below) | | | | the list of what must be fixed |
| Sun 2027-01-03 | the screens of S44, S45 and S46 | the screens | the clean-up of the live demo (`gate1.md`), fixes | S46 | the user guide, the draft of the presentation |
| Mon 2027-01-04 | everyone: what is still open, one rehearsal of the presentation | | | | Gate 2 |
| **Tue 2027-01-05** | everyone: the presentation and demo | | | | the final report, **the hand-in** |

S47 to S52 and S54 to S56 have no date. Take the next one when everything of yours above is finished or waits for someone; what isn't done when we agree to stop (SC-6) stays out. EloRSL builds S55 and S56, so the teams don't wait for them.

### What we hand in

The course's teaching assistant answered on 2026-12-16: around 2027-01-05 the whole app has to work, and we present it. A few small bugs are fine as long as none of them breaks the app. The sandbox may run on a server of the team instead of the faculty's. So when there is too little time, we fix what breaks an exam first and leave small flaws as known limits.

Rok owns the list and everything in it that has no other name.

| What | Who | Draft | Ready |
| --- | --- | --- | --- |
| The platform, live, with the demo accounts | both teams | 2027-01-02 | 2027-01-05 |
| The public repository with its licence, README and docs | EloRSL | | 2027-01-05 |
| A user guide for professors and students (`docs/guide.md`), with pictures of the new screens | EloRSL, with pictures from butarca | 2027-01-03 | 2027-01-05 |
| The report on the AI's quality (`docs/ai-quality.md`) | whoever runs the test | | 2026-12-23 |
| The recording of the Gate 1 run | EloRSL | | 2026-12-30 |
| The presentation and a live demo. Each team prepares the part on its own work | EloRSL, with one person from each team | 2027-01-03 | 2027-01-04 |
| The final report | EloRSL | in the last week | 2027-01-05 |

### The team test

On 2027-01-02 everyone takes one whole exam on the live site, in about an hour: one person is the professor, the others are students, on their own computers and one on a phone. Rok opens one issue for the whole test, and each person writes all their problems there in one comment: what they did, what they saw and what they expected. The same day Rok turns them into one list in the issue's description, each problem once: what must be fixed before the hand-in and by whom, and below it the rest, which goes in the final report as known limits.

### What can go wrong

Rok looks at this table on every date above. The sign decides, not the hope that it will still work out.

| Sign | What we do |
| --- | --- |
| On 2026-12-23 the exam editor isn't open yet | Rok decides the same day which screens keep their old look, and whether butarca also writes the small missing ones (S11, S13, S14), which lukaazman then approves |
| No AI model passes all six quality bars by 2026-12-23 | We use the best one. `docs/ai-quality.md` and the final report say which bar it misses. The professor confirms every score anyway (ADR-003) |
| Cloudflare stops a run because of its CPU time (`exceededCpu` in the logs) | Both `recheck.submit` and the grading job go over 10 ms, but the measurement had no stopped run, and a smaller batch doesn't get under it (#173). So the limits stay. Rok checks the live site's logs before Gate 1 and decides again if a run was stopped |
| The trial run of the Gate 1 script fails | Its fixes come before S44, S45 and S46 |
| The Gate 1 run fails on 2026-12-30 | What breaks an exam is fixed first. Rok repeats the run on 2027-01-02 |
| The sandbox program doesn't run on its server by 2026-12-28 | It has to be finished before the hand-in, so Rok decides the same day who helps timursic2 and which tasks move for it |
| S45 isn't in `main` by 2026-12-26, or S46 has no pull request yet | Rok decides the same day who goes on with it while bjaksic84 has little time: timursic2 after S44, or butarca |
| butarca has more than two screens waiting | The Gate 1 script or `grading.trial` goes to someone else, or tzuntar reviews a screen |
| Someone can't work for more than a day | They say so in the team chat. Their issues get a new owner the same day, and their pushed branch shows how far they got |
| The live site, the AI or the sandbox is down during the presentation | We show the recording, or the app on our own computer with the demo data (`pnpm dev`) |

After M4, the activity follows the item, not the milestone: everything left of Part 1, the new design of existing screens included, is A24; S44 is A31, S45 is A32, and S46 to S56 are A33, each with its screen.

If time runs short, the Part 2 items that aren't Core are left out first, from the last one in the table up. The server sandbox isn't one of them: we finish it before the hand-in. Part 1's screens are never dropped for a Part 2 item. If the Core screens aren't all in the new design by 2026-12-26, the missing Part 1 screens still start then, and the rest of the new design follows them: a working screen with the old look is better than a missing one.

## Part 1 items

"Owner" builds the item, or built it. "With" builds a part of it. "By" is the milestone it must be done by; what is still open is under "State" in `conventions.md` section 12. Whose code it is today is in section 6 there.

### Accounts and language

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S1 | Core | Sign-in with Google or GitHub. The professor role goes only to emails in `PROFESSOR_EMAILS`; everyone else is a student. A student's enrolment number has exactly 8 digits. Demo sign-in works only while `DEMO_MODE` is `"true"`. The sign-in page links to a privacy page (`/privacy.html`), which Google needs before anyone outside its test list can sign in. | bjaksic84 (EloRSL built it) | | M1 (demo sign-in), M2 (OAuth) |
| S2 | Core | A student joins an exam with the join code and an enrolment number, which is unique per exam. The professor can correct a student's enrolment number. | bjaksic84 | | M3 |
| S3 | | The professor uploads a class list of enrolment numbers. When one exists, only listed numbers can join. | bjaksic84 | lukaazman (upload form) | M4 (endpoint), M6 (form) |
| S4 | Core | Each student sees only their own work. Every endpoint enforces access (G8). | bjaksic84 | everyone; EloRSL reviews | M3 |
| S5 | Core | The interface is in Slovene and English, with a language switch. All text is in `sl.json` and `en.json`, and CI fails on a missing key. | EloRSL | everyone | M3 |

### The professor sets up an exam

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S6 | Core | An exam has 1 to 10 tasks. For each task, the professor writes instructions, tips, a rubric, and public and hidden tests by hand. | butarca | | M3 |
| S7 | Core | The professor sets the grading scale in points or percent, with the thresholds for 6 to 10. | butarca | | M3 |
| S8 | Core | The professor sets the opening and closing times and whether the editor offers autocomplete. | butarca | | M3 |
| S9 | Core | The professor can change the closing time while the exam is Scheduled or Open (D26). Setting it to now closes the exam 60 seconds later. | butarca | | M3 |
| S10 | | Before publishing, the professor previews the exam as students see it and tries the AI grading on sample code. | butarca (preview, trial endpoint) | lukaazman (trial screen) | M6 |

### Students take the exam

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S11 | | A practice exam opens at its opening time, never closes and is never checked or graded (D25). | lukaazman (exam page) | butarca (`stateOf`, create form) | M6 |
| S12 | Core | The exam page shows instructions, tips and rubric next to a CodeMirror editor with syntax highlighting, line numbers and automatic indentation, and autocomplete only when the exam allows it. | timursic2 | | M3 |
| S13 | | Students can upload a `.txt` file or drop it onto the editor. If the editor has code, the page asks before replacing it. | lukaazman | | M6 |
| S14 | | The browser saves the editor's code every 5 seconds, so a crash or refresh doesn't lose it. | lukaazman | | M6 |
| S15 | Core | **Run public tests** runs the public tests in the runner. The page says these results don't decide the grade. | timursic2 | | M3 |
| S16 | Core | **Submit for grading** asks for confirmation, then shows "Submitted at HH:MM" and the receipt: submission ID and SHA-256 of the code. | timursic2 | tzuntar (endpoint) | M3 |
| S17 | Core | A countdown based on the server's time shows the time left. The page warns when the editor's code differs from the last submission. | timursic2 | | M3 |
| S18 | Core | The server records each submission's arrival time by its own clock, with a 60-second grace period the page doesn't show. Later work is stored, marked late, and the professor accepts or rejects it. | tzuntar | bjaksic84 (late decisions) | M3, M4 (late decisions) |
| S19 | Core | Only submitted code counts. The counted submission is the latest accepted late one, otherwise the latest on-time one. | bjaksic84 | | M3 |

### Hidden tests

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S20 | Core | On submit, the server stores the code with its hash and arrival time before replying. The student gets the receipt and nothing else. | tzuntar | | M3 |
| S21 | Core | Students never receive a hidden test's input or expected output. Expected outputs never go to the runner or the AI. Each endpoint has a test for this (SEC-1). | tzuntar | everyone | M3 |
| S22 | Core | After the exam closes, the professor's review screen runs every counted submission against the final version's hidden tests in the runner, one submission at a time, each in a fresh interpreter with no network access and a time limit per test. If the page closes, the next visit continues where it stopped. | timursic2 | bjaksic84 (screen) | M3 |
| S23 | Core | The server compares outputs with the comparison rule, stores pass or fail with the exam version, and students see the results only after the release. | lukaazman | timursic2 (rule) | M3 |

### Changes to the exam

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S24 | | During the exam, the professor changes a task with a note. Students see a banner with the note, and students who already submitted that task are told they can submit again. | butarca | timursic2 (banner) | M4 |
| S25 | Core | Each submission records the exam version it was made against. | tzuntar | butarca (versions) | M3 |
| S26 | | After the exam, the professor removes a task from the grade. Its points come off the maximum, and the professor chooses whether students keep earned points as a bonus. Grades are capped at 10. | butarca | | M4 |
| S27 | | If results were already released, a task removal sends every student a `grade_changed` notice. | butarca | | M4 |

### Grading after the deadline

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S28 | Core | Each counted submission is sent to the AI with the task, the "ai" criteria, the numbered code and the check summary, unless its code is longer than `LIMITS.aiCodeBytes`: the professor grades that one. The AI never gets a name, an enrolment number, a user ID, a test input or an expected output. | lukaazman | | M3 |
| S29 | Core | The "runs" criterion gets its points from the hidden tests (`runsPoints`). For the other criteria, the AI suggests points and a reason, quoting the code, even if the code doesn't compile. | lukaazman | | M3 |
| S30 | Core | If the AI is down or the daily budget is used, grading waits and continues later. | lukaazman | EloRSL (jobs) | M3 |

### The professor reviews

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S31 | | During and after the exam, the professor sees who has submitted, including late work, and accepts or rejects late submissions. | bjaksic84 (endpoints) | lukaazman (screen) | M4 (endpoints), M6 (screen) |
| S32 | Core | When the review screen opens after the exam, the hidden-test check starts on its own and shows progress. Submissions not checked yet are marked. | timursic2 | bjaksic84 (screen) | M3 |
| S33 | Core | The review screen shows the student's code with the AI's quoted lines highlighted, next to the suggested points and reasons. | bjaksic84 | | M3 |
| S34 | Core | The professor confirms or changes each score, or accepts all of one submission's scores, then jumps to the next submission. A filter shows what still needs review. | bjaksic84 | | M3 |
| S35 | | Every score shows whether it came from the AI, the tests or the professor, with a history of changes. | bjaksic84 (endpoint) | lukaazman (screen) | M6 (screen) |
| S36 | Core | The professor releases the results once every counted submission is checked and every score is confirmed. | bjaksic84 | | M3 |
| S37 | | The professor exports grades with enrolment numbers as a CSV file (D18). | butarca | | M4 |

### Students see their results

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S38 | Core | After the release, students see points, reason and comment per criterion, hidden test results (passed of total), total and grade, labelled "Suggested by AI, confirmed by your professor". | bjaksic84 | | M3 |
| S39 | Core | Grades come only from confirmed scores, through `grade()` in `packages/core`. | butarca | | M3 |

### Demo and handover

| ID | Core | Item | Owner | With | By |
| --- | --- | --- | --- | --- | --- |
| S40 | Core | Demo accounts and demo data (`docs/demo-data.md`). The demo professor creates an exam, the demo students submit, and setting the closing time to now closes the exam; opening the review screen then starts the hidden-test check and the grading. | timursic2 | everyone (fixtures) | M1 (accounts), M3 (data) |
| S41 | Core | A README with setup steps, the demo accounts and a walk-through of one whole exam. It says that hidden tests run in the professor's browser until Part 2, that the platform assumes a supervised exam, and that Part 1 is for demo and test users only. | EloRSL | | M4 |
| S42 | | For the hidden tests, Part 2 changes only where they run. Submissions, arrival times, comparison and grading MUST work unchanged when a server runner replaces the browser runner. | everyone | | always |
| S43 | Core | The Gate 1 script runs as an automated Playwright test with the AI fake and the fake clock (`docs/gate1.md`). | EloRSL | everyone | M2 (stand-ins), M3 (real parts) |

## Part 2 items

"Core" here means that Gate 2 needs it. "Server" and "Screen" name who builds each half, and "By" is the target for the server half; its screen is built at the same time from the contract. The non-Core items are in the order they are built, after S44, S45 and S46 or while those wait for someone.

| ID | Core | Item | Server | Screen | By |
| --- | --- | --- | --- | --- | --- |
| S44 | Core | **Server sandbox.** After the exam closes, a sandbox on a server of the team runs the hidden tests through the runner contract (ADR-004, SEC-14), with the same results as the browser runner on the shared cases. Nothing else changes (S42). While the sandbox is off or doesn't answer, the professor's browser runs the tests as in Part 1. | timursic2 (the program), bjaksic84 (the API side) | lukaazman | 2026-12-30 |
| S45 | Core | **AI drafts.** The AI drafts a task's rubric and its tests from the instructions. The professor changes and accepts each draft; nothing reaches the exam without that. | bjaksic84 | lukaazman | 2026-12-26 |
| S46 | Core | **Repeated grading.** The AI grades each submission several times within the daily budget (ADR6-5), and the review screen warns when its suggestions disagree. | bjaksic84 | lukaazman | 2027-01-03 |
| S47 | | Students see whether a submission is being graded or graded, without any points before the release. | bjaksic84 | lukaazman | if there is time |
| S48 | | The professor sees how often they kept the AI's points. | lukaazman | lukaazman | if there is time |
| S49 | | The review screen flags identical solutions to the same task. | bjaksic84 | lukaazman | if there is time |
| S50 | | The professor removes a single criterion from the grade, as S26 does for a task. | bjaksic84 | lukaazman | if there is time |
| S51 | | The professor gives one student a later deadline (`stateOf` and `isOnTime` already take `studentId`). | timursic2 | lukaazman | if there is time |
| S52 | | After the release, a student asks for a re-check of a score, and the professor answers. | timursic2 | lukaazman | if there is time |
| S53 | | **Finish early.** A student finishes the exam before the closing time, after an overview that shows every task without a submission or with changes that weren't submitted (S17). It is final: they can't submit anything more in that exam. What they submitted before counts as usual, the hidden-test check and the grading still wait for the closing time, the professor's live list (S31) shows who has finished, and a practice exam can't be finished (#144). | butarca | lukaazman | 2026-12-30 |
| S54 | | **Class statistics.** After an exam closes, the professor opens one page about the whole class: how many students submitted, the average and median grade, how many passed, how the grades are spread, and for each task the average points and the hidden tests that passed. Only confirmed points count. It also shows S48. | lukaazman | lukaazman | if there is time |
| S55 | | **SQL tasks.** The professor chooses the language of each task before it is published; a task without one is Python. In an SQL task, a test's input holds the tables (`CREATE TABLE`, `INSERT`), the student writes the statements, and each row prints as one line with `\|` between the columns, compared as every output is (ADR-004). The hidden tests run in the server sandbox, and in the professor's browser when the sandbox can't run the language. The AI drafts no tests for SQL. | EloRSL | EloRSL | if there is time |
| S56 | | **JavaScript tasks.** The same as S55 for JavaScript: a program reads the input with `readline()` and prints with `console.log()`. | EloRSL | EloRSL | if there is time |

## Gate 2

Gate 2 ends Part 2. Rok runs it on the deployment on 2027-01-04, with the real AI and the new design:

1. The Gate 1 script (`docs/gate1.md`, "On the deployment") passes, with the sandbox running the hidden-test check. Every check result is the same as with the browser runner.
2. With the sandbox turned off, the professor's browser runs the hidden-test check of the next exam.
3. In a new exam, the AI drafts the rubric and the tests of a task. The professor changes one of each, accepts them and publishes.
4. Each submission of that exam is graded several times. A submission whose suggestions disagree has the warning, and one whose suggestions agree doesn't; a test with the AI fake covers both cases in CI.
5. Every screen a student or the professor opens is in the new design, in Slovene and in English.

## Not in the hand-in: MUST NOT build

| Feature | Where it belongs |
| --- | --- |
| Student code running on any server except the sandbox of S44 | Never |
| AI drafting of whole tasks | Part 3 |
| Languages other than Python, SQL and JavaScript | Part 3 |
| Common-mistake summaries, statistics over several exams | Part 3 |
| Sign in with Microsoft, passwords, email sign-in | Not planned (Microsoft is reviewed at Gate 1) |
| An admin page | Not planned |
| Email or push notifications | Not planned |
| WebSockets or server-sent events | Not planned (polling only, D11) |
| A staging environment, release tags | Part 3 |
| Any paid service, or a service that needs a credit card | Never |
