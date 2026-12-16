# EloRSL: Planning, approvals and the gates

**Goal:** both teams always know what to build next, nobody waits for you longer than a day, and the project is handed in on 2027-01-05.

You do no development. You plan, write the docs, approve the contracts and the other files `.github/CODEOWNERS` gives you, run Gate 1 and Gate 2, and hand the project in. Until 2026-12-09 you built the foundation; its modules now belong to the two teams (`conventions.md` section 6).

**Read first:** `conventions.md`, `glossary.md`, `scope.md`, `architecture.md`, `gate1.md`, every ADR.

**AI agents:** if you work with an AI agent, it MUST read `AGENTS.md` in the repository root before it starts any task (`conventions.md` section 10).

## You own

| Kind | What |
| --- | --- |
| Docs | everything in `docs/` except the role logs and `docs/ai-quality.md`; `AGENTS.md`; `README.md` |
| Contracts | you approve every change to `packages/contracts`, `types.md`, `api.md` and `data-model.md`; whoever builds the feature writes it (`conventions.md` section 2) |
| Repository | root config, dependencies, `.github/`, `.gitignore`, the Playwright config, the GitHub variables and the deploy credentials |
| Services | the GitHub repository (`EloRSL/CodeMark`); one of the Cloudflare administrators (D23) |

## Tasks in order

Project management (A0) runs alongside every task: the risk register, a short progress report at each milestone, and the final report.

### By 2026-12-18 (M4)

1. From now to the hand-in: answer every contract change within one working day, before your other tasks, and look once a day for what waits (pull requests without a review, issues that wait for another one), because the backend team builds on it. Check that it does what the scope item says and nothing more, that the docs and `packages/contracts` say the same, and that it keeps the security and capacity rules (`architecture.md` sections 6 and 7). The first ones are the AI drafts (S45), repeated grading (S46) and how the sandbox gets its work (S44).
2. Review the six ADRs (ADR-R3) against those contracts.
3. The README (S41): setup, the demo accounts, a walk-through of one exam, the three Part 1 statements, and the database export to run after every release (`wrangler d1 export codemark-db --remote`). The export stays in a private folder that only the Cloudflare administrators can open (D23).

### By 2026-12-23 (M5)

4. By 2026-12-22, set `AI_MODEL` from the recommendation in `docs/ai-quality.md`, and `AI_PROVIDER=workers-ai` once the `AI` binding is in `main` (issue #91).
5. Run the Gate 1 script on the deployment (`gate1.md`) and record the run for the course professor. Afterwards, check the request and D1 usage in the Cloudflare dashboard. An exam with 300 students is about 36,000 requests in two hours, and the total must stay under the 100,000 requests a day, at no cost.

### By 2027-01-05 (M6)

6. From 28 to 30 December, approve timursic2's pull requests, because bjaksic84 has less time.
7. On 2026-12-30, decide whether the sandbox stays in the hand-in, and at the end of 2027-01-03 freeze `main`: from then on only fixes are merged (SC-6).
8. Run Gate 2 (`scope.md`) on 2027-01-04. Then the hand-in (A34): the full test run, the final docs and guides, the presentation and demo with the team, and the final report.

## When someone is away

When nobody on a `.github/CODEOWNERS` line can review within a working day, you approve and merge that pull request yourself, after CI and the author's reviews, or ask tzuntar to review it (`roles/frontend.md`, "Where tzuntar helps"; `conventions.md` section 12, step 4).

## MUST NOT

- Commit a secret, `.dev.vars`, or the Cloudflare account email.
- Change a contract the teams already build on, or approve such a change, without telling the owner of each module it touches in an issue.

## Done when

Gate 1 and Gate 2 have passed on the deployment, and the project, its docs and its final report are handed in.
