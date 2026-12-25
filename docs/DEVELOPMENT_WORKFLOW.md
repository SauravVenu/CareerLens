# CareerLens Development Workflow

This document defines the Git, branching, commit, pull request, code review, and conflict-prevention standards for the CareerLens repository.

## Core Rules

- **Never commit directly to `main`.** All changes must go through a feature/task branch and a pull request.
- **Keep `main` deployable.** Every merged PR should leave the repository in a clean, working state.
- **Never commit secrets.** Local `.env` files, API keys, and credentials must stay out of Git. Only commit sanitized templates such as `.env.example`.

## Branch Naming Convention

Always create branches from the latest `origin/main`:

```bash
git fetch origin
git checkout -b <branch-name> origin/main
```

Use lowercase, hyphen-separated names with a clear prefix:

| Prefix | Purpose | Example |
| --- | --- | --- |
| `phase-<n>/` | Planned milestone or foundation tasks | `phase-1/repository-foundation` |
| `feat/` | New user-facing or backend feature | `feat/frontend-onboarding-form` |
| `fix/` | Bug fix | `fix/backend-token-validation` |
| `docs/` | Documentation-only updates | `docs/api-contract-clarification` |
| `chore/` | Tooling, CI, config, or maintenance | `chore/update-gitignore` |
| `refactor/` | Code restructuring without behavior change | `refactor/ai-provider-interface` |

## Commit Conventions

Write concise, imperative commit messages using the Conventional Commits format:

```text
<type>(<optional-scope>): <short summary>
```

Examples:
- `docs(foundation): add architecture, workflow, and API contract docs`
- `chore(git): extend .gitignore for Python, FastAPI, and Supabase`
- `feat(frontend): add student profile input form`
- `fix(backend): handle expired Supabase JWT gracefully`

Keep commits focused and logical so history is easy to review and revert if needed.

## Pull Request Process

1. **Sync with `origin/main`** before opening a PR to catch conflicts early.
2. **Open a PR targeting `main`** with a clear title and description covering:
   - What changed and why.
   - How it was verified (checks, manual verification, or tests).
   - Any follow-up tasks or manual steps required.
3. **Keep PRs focused and reasonably sized.** Avoid mixing unrelated changes (e.g., frontend UI changes and backend schema migrations) unless they are tightly coupled.
4. **Do not self-merge** without agreement; wait for peer review and required checks.

## Code Review Standards

Both developers review each other's pull requests. Reviewers should check for:

- **Correctness & clarity:** Does the change fulfill the task cleanly and understandably?
- **Security & secrets:** Are there any accidental credentials, tokens, or unsafe defaults?
- **Architecture alignment:** Does the change respect frontend/backend boundaries and [PROJECT_ARCHITECTURE.md](./PROJECT_ARCHITECTURE.md)?
- **Contract compliance:** Do API changes follow [API_CONTRACT.md](./API_CONTRACT.md)?
- **Documentation:** Are relevant docs updated when behavior or setup changes?

Keep feedback constructive, specific, and actionable.

## Conflict Prevention

With two developers working in parallel, most merge conflicts can be avoided by following these practices:

1. **Respect directory ownership:** Tarun primarily works in `apps/web/` and Sourav primarily works in `apps/api/` and `supabase/`.
2. **Coordinate on shared files:** Communicate before editing shared root or documentation files (`README.md`, `.gitignore`, `docs/API_CONTRACT.md`).
3. **Pull frequently:** Rebase or merge `origin/main` into active feature branches regularly, especially after a PR is merged.
4. **Keep branches short-lived:** Break large tasks into smaller PRs that merge quickly rather than letting branches diverge for days.
