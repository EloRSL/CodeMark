# EloRSL: Planning, approvals and the gates

**Goal:** both teams always know what to build next, nobody waits for you longer than a day, and the project is handed in on 2027-01-05.

You plan, write the docs, approve the contracts and the other files `.github/CODEOWNERS` gives you, run the gates, and hand the project in. You built the foundation, whose modules now belong to the two teams (`conventions.md` section 6), and the SQL and JavaScript tasks (S55, S56).

**Read before your first task, and later only what a task needs:** `conventions.md`, `glossary.md`, `scope.md`, `architecture.md`, `gate1.md`, every ADR.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Docs | everything in `docs/` except the role logs and `docs/ai-quality.md`; `AGENTS.md`; `README.md` |
| Contracts | you approve every change to `packages/contracts`, `types.md`, `api.md` and `data-model.md`; whoever builds the feature writes it (`conventions.md` section 2) |
| Repository | root config, dependencies, `.github/`, `.gitignore`, the Playwright config, the GitHub variables and the deploy credentials |
| Services | the GitHub repository (`EloRSL/CodeMark`); one of the Cloudflare administrators (D23) |

## Tasks in order

Project management (A0) runs alongside every task: the risk register, a short progress report at each milestone, and the final report. On every date in "What is left, by date" (`scope.md`), compare the table with `main` and the open issues. For everything that is missing, decide the same day: help, a new owner, or out.

1. Up to the hand-in: answer every contract change within one working day, before your other tasks, and look once a day for what waits (pull requests without a review, issues that wait for another one). Check that a contract does what the scope item says and nothing more, that the docs and `packages/contracts` say the same, and that it keeps the security and capacity rules (`architecture.md` sections 6 and 7).
2. After the Gate 1 run: write down the day's requests and D1 usage from the Cloudflare dashboard, and look for `exceededCpu` in the logs. An exam with 300 students is about 36,000 requests in two hours, and the total must stay under the 100,000 requests a day, at no cost.
3. On 2027-01-02, lead the team test (`scope.md`).
4. On 2027-01-04, run Gate 2 (`scope.md`), rehearse the presentation once with the team, and finish the user guide.
5. Write the final report. It answers each result we promised the course, with its proof: one whole exam on the live site (Gate 1), the AI's quality (`docs/ai-quality.md`), no hidden test data in any response (the tests), no cost (the usage after Gate 1), Part 2 (Gate 2), and the open repository with its docs. It also says what we changed and why.
6. After every release of results, export the database (`runbook.md` section 7), which stays in a private folder that only the Cloudflare administrators can open (D23).
7. Hand everything in on 2027-01-05 (A34).

## When someone is away

When nobody on a `.github/CODEOWNERS` line can review within a working day, you approve and merge that pull request yourself, after CI and the author's reviews, or ask tzuntar to review it (`roles/frontend.md`, "Where tzuntar helps"; `conventions.md` section 12, step 4).

When you are away yourself, say so beforehand and answer every open contract and question first. timursic2 then decides for the backend and lukaazman for the frontend (`conventions.md` section 2).

## MUST NOT

- Commit a secret, `.dev.vars`, or the Cloudflare account email.
- Change a contract the teams already build on, or approve such a change, without telling the owner of each module it touches in an issue.

## Done when

Gate 2 has passed on the deployment too, and the project, its docs and its final report are handed in.
