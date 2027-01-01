# Runbook

What to do when something on the live site (`https://codemark.elorsl.workers.dev`) doesn't work, and how to reset the demo. Most steps need one of the three Cloudflare administrators: EloRSL, timursic2 or tzuntar (D23). Run the commands from `apps/api`, after `pnpm install` and `pnpm exec wrangler login`; only those of section 8 run from the repository root.

| What you see | Go to |
| --- | --- |
| The site doesn't open, or a page broke after a merge | section 2 |
| Hidden tests aren't being checked | section 3 |
| The AI suggests nothing | section 4 |
| Every request fails | section 5 |
| Demo exams are used up, or a gate or the presentation comes next | section 6 |
| Data was lost or damaged | section 7 |
| Something breaks during the presentation | section 8 |

## 1. Is everything running?

| Part | Check | Expected |
| --- | --- | --- |
| The app | open the live site | the sign-in page with the Demo banner |
| The API | open `/api/me` signed out | `401` with `UNAUTHENTICATED` |
| The runner site | open `https://codemark-runner.pages.dev/clear.txt` | the text `ok` |
| The last deploy | the newest "Deploy" run in the repository's Actions tab | green |
| The cron and the logs | `pnpm exec wrangler tail codemark` | four runs a minute, each with the outcome `Ok` |
| The server sandbox | the command below | a time in the future |

```sh
pnpm exec wrangler d1 execute codemark-db --remote --command "SELECT datetime(seen_until / 1000, 'unixepoch') AS seen_until_utc, datetime('now') AS now_utc FROM sandbox_status"
```

The sandbox asks for work every `LIMITS.sandboxPollMs` (30 seconds), and each time moves `seen_until` at least two minutes ahead. A time in the past means that it isn't asking.

## 2. The site broke after a merge

1. Press **Revert** on the pull request, and look for the cause afterwards. A revert is an emergency: Rok merges it without waiting for approvals, and when he isn't there, anyone `.github/CODEOWNERS` names approves it at once. CI and the deploy take about five minutes.
2. When the site can't wait that long, an administrator first puts the version before it back, which takes seconds: in the Cloudflare dashboard under Workers & Pages → `codemark` → Deployments → **Rollback** in that version's menu, or with `pnpm exec wrangler rollback`. This changes neither the database nor the runner site, and the next merge deploys `main` again, so the revert still has to follow.

Neither of them undoes a migration, so tell Rok when the pull request had one.

A red "Deploy" run names the step that failed. What is live then depends on the step: `architecture.md` section 5, "The deployment".

## 3. Hidden tests aren't being checked

The check starts when the cron has closed the exam, about a minute after the closing time.

1. Keep the review screen open as the professor. While the sandbox is checking, the screen says so. When the sandbox stops answering, the professor's browser takes over by itself after a few minutes, as long as that page stays open. Nothing is lost or checked twice.
2. If section 1 says that the sandbox isn't asking, timursic2 restarts its service on the server and reads its log (`apps/sandbox/README.md`, "Operation"). It stops by itself on an error that asking again can't solve, such as a wrong secret.
3. To check an exam without the sandbox on purpose, as Gate 2 needs, stop the service on the server and start it again afterwards.

The overview of a closed exam says who checked it.

## 4. The AI suggests nothing

The AI status on the review screen shows how many gradings wait, how many failed, and today's Neurons.

| What it shows | What happens | What you can do |
| --- | --- | --- |
| Gradings wait, and today's Neurons are at the budget (`LIMITS.aiDailyGradingBudget`) | they go on at 00:05 UTC the next day | wait |
| Gradings wait, and today's Neurons are far below the budget | Workers AI refused a call (error 3036 or 4006), and the job tries again an hour later; or the cron doesn't run (section 1) | look at Workers AI in the Cloudflare dashboard: other use of the same account counts too |
| Gradings failed | the AI failed five times on a submission, so its criteria have no suggestion | the professor sets those points by hand |
| Nothing waits or failed, but a submission says "Grade by hand" | its code is longer than `LIMITS.aiCodeBytes`, so it isn't sent to the AI | the professor sets those points by hand |

If the AI stays down and the demo still needs suggestions, Rok sets the repository variable `AI_PROVIDER` to `fake` and runs the newest "Deploy" run again. The fake's points mean nothing, so say that when you show them, and set the variable back afterwards.

## 5. Every request fails

The free plan has daily limits: 100,000 requests for the Worker, and 5 million rows read in D1. Over a limit, requests fail until 00:00 UTC. The Cloudflare dashboard shows today's use, under `codemark` for the requests and under `codemark-db` for the rows. Nothing resets a limit earlier, so show the app on a computer instead (section 8).

## 6. Reset the demo

What the reset deletes and keeps is in `demo-data.md`. Never run it during a gate run, or while someone uses the demo.

1. Make a backup (section 7).
2. Write the SQL file: `pnpm exec tsx seed/generate-reset.ts`. Do it right before the next step, because the exams' times are counted from this moment.
3. Apply it: `pnpm exec wrangler d1 execute codemark-db --remote --file=seed/demo-reset.sql`.
4. If it answers "job … is still running, nothing was reset", a grading is running. Nothing has changed. Apply the same file again a few minutes later.
5. Sign in as Demo Professor: the list has exactly the Demo exam, the Practice exam and the Closed exam.

## 7. Backup and restore

**Backup:** `pnpm exec wrangler d1 export codemark-db --remote --output=<file>`. The file holds people's emails and their sessions. Keep it in a private folder outside the repository, and never send it to anyone. While the export runs, the database answers nobody.

**Restore:** D1 Time Travel takes the whole database back to any minute of the last seven days: `pnpm exec wrangler d1 time-travel restore codemark-db --timestamp=<time, like 2027-01-04T10:00:00Z>`. Everything written after that time is gone, also submissions, scores and sign-ins, and today's Neurons are counted from fewer calls. So ask Rok first, and use the reset (section 6) when only the demo exams are wrong.

## 8. During the presentation

1. Show the recording of the rehearsal, or
2. run the app on a computer, from the repository root: `pnpm db:reset`, then `pnpm dev`, and open `http://localhost:5173`. It has the same demo accounts and exams, needs no Cloudflare login, and grades with the AI fake. The cron runs only when you start it, with `pnpm cron`: once to close an exam, and once more for each grading job.

Prepare the second one on the presenting computer the day before: `pnpm install` and the first start need the internet.
