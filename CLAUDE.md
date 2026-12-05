# Working in this repository

## Every change goes to `dev` first

The real site deploys from `main`. A development site deploys from `dev`: it has its own
database and sends no emails (README, "A development site"). The owner tries each change
there before it goes live, and has asked every Claude session to work this way:

1. **Start from `dev`.** Branch from `origin/dev`, not `main`.
2. **Put the finished change straight onto `dev`**, with no pull request. Run `npm test`
   and `npm run build` first, then `git push origin HEAD:dev`. The owner has given
   standing permission to push to `dev`. If the push is refused because `dev` has moved,
   `git fetch origin`, merge `origin/dev` into your work and push again. Never force-push.
3. **Tell the owner** it's on the development site and what to try there.
4. **When the owner says it's right, open a pull request from `dev` to `main`.** If one is
   already open it carries your change too: add yours to its description. The owner
   merges it; never merge it yourself. `main` takes a pull request only when it is up to
   date with `main` and Build, Test (Node 20) and Test (Node 22) pass, so if `main` has
   commits `dev` lacks, merge `origin/main` into `dev` and push before opening it.
5. **After it merges, bring `dev` level with `main`:** `git fetch origin`, then
   `git push origin origin/main:dev`. If that isn't a fast-forward, merge `origin/main`
   into `dev` and push that.

Keep to these:

- Never open a pull request to `main` from any branch but `dev`, unless the owner asks.
- A pull request from `dev` carries everything on `dev`, so only finished work goes there.
  If something on `dev` is wrong, fix or revert it on `dev` before the pull request.
- A change with nothing to try on the site (documents, tests) still goes through `dev`;
  its pull request to `main` can be opened straight away.
