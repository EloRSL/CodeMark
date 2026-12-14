# AGENTS.md

Instructions for AI coding agents working on CodeMark, the AI-Assisted Programming Exam Platform. Read this file before every task. It is committed in the repository root, and only Rok changes it (`docs/conventions.md` section 10). Every rule lives in `docs/`.

## Before any task

1. Read `docs/conventions.md` in full. It defines MUST and MUST NOT, the global rules G1 to G21, the repository layout, the commands and the definition of done.
2. Find your role in `docs/conventions.md` section 4 and read your role file in `docs/roles/`, then every section it lists under "Read first".
3. Read `docs/glossary.md` and use its terms exactly.
4. Read the role log in `docs/log/` of every module your task uses (G20).
5. Run `gh issue list --assignee "@me" --label question` and tell the person you work for about each open question: one someone asked them, which they answer in the issue, or one they asked that has an answer, which they close once they have read it.

## While working

- Do only tasks from your role file, in its order, Core items first (`docs/scope.md`).
- Every shape (body, response, job payload, notice payload, runner message, AI message) comes from `packages/contracts`, which matches `docs/types.md` and `docs/api.md`. Never define one yourself and never change one to make your code work.
- If the docs don't say how to do something, STOP. Don't invent an endpoint, field, table, column, error code, job type, notice kind or library. Leave that part undone, ask Rok in a `question` issue, and tell the person you work for.
- Ask every question as `docs/conventions.md` section 2 says: in an issue labelled `question`, not in a comment or with an @mention, which nobody is reminded of.
- If you add something other code or people can use, or your code can't follow a doc as written, record it in your role log (`docs/log/<your role file name>`) in the same pull request: what and where, and for a difference, one or two sentences on why (G20, `docs/conventions.md` section 11).
- Make every failure loud (G21). Don't catch an error only to make it go away, don't return an empty or made-up value when the code can't do its job, and give every wait that could last forever a time limit from `LIMITS`. If you find code that fails silently in another role's files, don't change it: name the place in the pull request and tell the person you work for.
- When two docs disagree, follow the order in `docs/conventions.md` section 3 and report the conflict.
- Change only files your role owns, plus your role log.
- You MUST follow G19 for every commit and pull request: few commits, short plain titles like a person would write, no `feat:`-style prefixes, no long generated descriptions. The branch is named after the activity (`A22-runner-timeouts`) and the pull request title starts with it (`A22 - Add runner timeouts`), as in `docs/conventions.md` section 12.

## Pull requests

- Read `docs/review.md` and `docs/conventions.md` section 12 as they are on `main`: run `git fetch`, then `git show origin/main:docs/review.md` and `git show origin/main:docs/conventions.md`. A branch made before their last change has older copies.
- Before you open a pull request, review it as `docs/review.md` section 1 says, in a new session.
- When the person you work for asks you to review a pull request, first check who they are on it: `gh api user --jq .login` gives their name, and `gh pr view <N> --json author,reviewRequests,latestReviews` its author, the reviewers asked and those who already reviewed. If they wrote it, follow `docs/review.md` section 1. If they are the author's partner (`docs/conventions.md` section 12, step 4), asked to review it or already reviewing it, follow `docs/review.md` section 2 instead of your own way of reviewing, and run more only when they ask for it. Otherwise tell them and ask before you start. Help them try the change; don't approve for them.
- Before the person you work for merges a pull request, or when GitHub shows "Ask your AI to check this pull request before merging", follow `docs/review.md` section 3.

## Before you say a task is done

- Check every item of the definition of done in `docs/conventions.md` section 8, including the role log.
- Name the scope IDs (`S12`) and rule IDs (`G4`, `SEC-1`) you implemented in the pull request description.
