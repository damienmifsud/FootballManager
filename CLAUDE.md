# Every change goes to `dev` first

The real site deploys from `main`. A development site deploys from `dev`, with its own
database; the only emails it sends are sign-in links (README, "A development site"). The
owner tries each change there before it goes live, and has asked every Claude session to
work this way:

1. **Start from `dev`.** Before changing anything, `git fetch origin` and merge
   `origin/dev` into your session branch.
2. **Test, then push straight to `dev`**, with no pull request. Run `npm test` and
   `npm run build`, then `git push origin HEAD:dev`: the owner has given every session
   standing permission to push to `dev`. If the push is refused because `dev` has moved,
   fetch, merge `origin/dev` into your branch, run both again and push. Never force-push.
3. **Tell the owner** the change is on the development site and what to try there. If a
   pull request from `dev` to `main` is already open, your change has joined it: add
   yours to its description as not yet tried, and tell the owner not to merge it until
   they have tried yours.
4. **When the owner says the change is right, open a pull request from `dev` to `main`.**
   First `git fetch origin`: `main` takes a pull request only if `dev` holds every commit
   on `main` and Build, Test (Node 20) and Test (Node 22) pass, so if `dev` lacks any,
   merge `origin/main` into `dev` and push. The pull request takes everything on `dev`
   live, not only your change: `git log --no-merges origin/main..origin/dev` lists it.
   Name every change in the description, and tell the owner about any that isn't yours,
   as they may not have tried it. If a pull request is already open, make sure its
   description lists yours as tried. Only the owner merges pull requests.
5. **When you learn the pull request has merged, bring `dev` level with `main`:**
   `git fetch origin`, then `git push origin origin/main:dev`. If that push is refused,
   merge `origin/main` into `dev` and push that.

Also:

- Put only finished work on `dev`. If your own change there turns out wrong, fix it or
  `git revert` it. If another session's looks wrong, tell the owner and leave it.
- Never open a pull request to `main` from any branch but `dev`, unless the owner says to
  skip `dev`. That branch must start from `origin/main`, or everything on `dev` goes live
  with it.
- A change with nothing to try on the site (the README, tests) still goes through `dev`.
  Say there is nothing to try, and open the pull request when the owner says to.
