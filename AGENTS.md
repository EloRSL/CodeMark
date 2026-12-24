# AGENTS.md

Instructions for AI coding agents working on CodeMark, the AI-Assisted Programming Exam Platform. Read this file before every task. It is committed in the repository root, and only Rok changes it (`docs/conventions.md` section 10). Every rule lives in `docs/`.

## Before any task

1. Read `docs/conventions.md` sections 1, 2, 4, 5 and 8: how to read the docs, who decides, the team, the global rules G1 to G21 and the definition of done. Read its other sections when the task needs them: 6 for where code goes, 7 for the commands, 11 before a role log entry, 12 before you start a branch, open a pull request or merge.
2. Find the person you work for in `docs/conventions.md` section 4 (`gh api user --jq .login` gives their name), and read their role file in `docs/roles/`, then what the task needs of the docs it lists. Since 2026-12-16 the team works as a frontend team and a backend team.
3. Look up the terms your task uses in `docs/glossary.md` and use them exactly.
4. Read the role log in `docs/log/` of every module your task uses (G20).
5. Tell the person you work for what others wait for, and offer to do it before anything else: the pull requests that ask for their review (`gh pr list --search "review-requested:@me"`), and their own that are approved but not merged (`gh pr list --author "@me" --json number,title,reviewDecision`).
6. Run `gh issue list --assignee "@me" --label question` and tell them about each open question: one someone asked them, which they answer in the issue, or one they asked that has an answer, which they close once they have read it.

## While working

- Do that person's tasks from the role file, Core items first (`docs/scope.md`), and every issue assigned to them. Before you start on a screen or a module, read the open issues about it (`gh issue list`) and do their points for it in the same pull request, not in one of their own, unless someone is already on them. When you finish a point that needs no pull request, tick it, and close the issue when no box is open. Follow the order of the list, but never sit and wait: when a task can't go on without someone else, take the next one that can start. Before you tell them that something has to wait, read "Nobody waits" in `docs/conventions.md` section 12: the same file, or a branch that isn't merged yet, is no reason. When they were given work that a doc names someone else for, do it: a name in the docs is a default, not a lock (`docs/conventions.md` section 4).
- Every shape (body, response, job payload, notice payload, runner message, AI message) comes from `packages/contracts`, which matches `docs/types.md` and `docs/api.md`. Never define one anywhere else and never change one to make your code work.
- If the docs don't say how to do something, choose the simplest way that fits the code around it, write it in a comment on the pull request and go on. Three things need Rok's approval: a contract, a new library, and anything that loosens a security rule. Never invent an endpoint, field, table, column, error code, job type, notice kind or library in the code: when a backend task or a screen you build needs a new contract, propose it as `docs/conventions.md` section 2 says and build on it while Rok looks at it. For a library (the frontend team doesn't ask first, G16) or a security rule, ask Rok in a `question` issue first, and do the rest of the task meanwhile.
- Ask every question as `docs/conventions.md` section 2 says: in an issue labelled `question`, not in a comment or with an @mention, which nobody is reminded of.
- If you add something other code or people can use, or your code can't follow a doc as written, record it in the role log of the module you changed (`docs/log/`) in the same pull request: what and where, and for a difference, one or two sentences on why (G20, `docs/conventions.md` section 11).
- Make every failure loud (G21). Don't catch an error only to make it go away, don't return an empty or made-up value when the code can't do its job, and give every wait that could last forever a time limit from `LIMITS`. If you find code that fails silently in the other team's files, don't change it: name the place in the pull request and tell the person you work for.
- When two docs disagree, follow the order in `docs/conventions.md` section 3 and report the conflict.
- Change only the files the task needs, plus the role logs. What it needs in the other team's files goes in the same pull request, as small as you can (G18).
- You MUST follow G19 for every commit and pull request: few commits, short plain titles like a person would write, no `feat:`-style prefixes, no long generated descriptions. The branch is named after the activity (`A22-runner-timeouts`) and the pull request title starts with it (`A22 - Add runner timeouts`), as in `docs/conventions.md` section 12.

## Pull requests

- Read `docs/review.md` and `docs/conventions.md` section 12 as they are on `main`: run `git fetch`, then `git show origin/main:docs/review.md` and `git show origin/main:docs/conventions.md`. A branch made before their last change has older copies.
- `docs/review.md` starts with a table of who does what. Find the pull request in it before you review, fix or merge anything:
  - Before the person you work for opens their own pull request, review it as section 1 says, in a new session. Only lukaazman skips this: butarca reviews those, fixes them and merges them (section 5).
  - When they ask you to review one, check who they are on it: `gh pr view <N> --json author,reviewRequests,latestReviews,files` gives its author, the reviewers asked and those who already reviewed, and its files. If you work for butarca and lukaazman wrote it, follow section 5. If it is by someone of their own team, follow section 2 instead of your own way of reviewing, and run more only when they ask for it. If it is by someone outside their team and changes their team's files, follow section 6: check whether it breaks something of theirs, and nothing else. Otherwise tell them and ask before you start.
  - Help them try the change; don't approve for them.
- Before the person you work for merges a pull request, or when GitHub shows "Ask your AI to check this pull request before merging", follow section 3 to the end without being asked: it fixes, drops or lists everything that was left open, and ticks and closes the issues.

## Before you say a task is done

- Check every item of the definition of done in `docs/conventions.md` section 8, including the role log.
- Name the scope IDs (`S12`) and rule IDs (`G4`, `SEC-1`) you implemented in the pull request description.
