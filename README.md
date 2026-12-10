# Team Dashboard — website (Olympic FC red & white)

A hosted version of the team dashboard (fixtures, results, training calendar, duties,
squad, stats, match video) with the things the chat artifact could **not** do:

1. **Server-stored shared data** for everyone on the team.
2. **A live, subscribable calendar feed** that Google Calendar and Outlook/Microsoft 365
   keep in sync automatically.
3. **One shared password** protecting the whole site — or, optionally, account
   login (Google / Microsoft / magic-link) with real roles.

The dashboard UI is reused unchanged in `components/Dashboard.jsx` (only a `"use client";`
line was added). A shim (`lib/clientStorage.js`) gives it a server-backed `window.storage`.
The colour scheme is set with the CSS variables at the top of `components/Dashboard.jsx`
(`--pitch` = Olympic FC red `#C8102E`); tweak there if the club updates its shade.

---

## Access model

Everyone signs in with their own email (Google, Microsoft or a magic link), or
with their mobile and a code sent to it on WhatsApp. What they can
see and do depends on their role: super admin, club admin, coach, parent or player, with
optional per-person overrides. The full ladder, how each role is assigned and what it
can do is in
[Account login and roles](#account-login-and-roles-google--microsoft--magic-link)
below.

It needs `AUTH_SECRET` and at least one sign-in provider. Until `AUTH_SECRET` is set
nobody can sign in: every page goes to the sign-in page, which says sign-in isn't
available. **Set `ADMIN_EMAILS` too**: it is the only way to reach `/admin`; without it
the site has no super admin.

There is no shared team code. Teams once had one (`SITE_PASSWORD`, or a `password` on
each team in `TEAMS`), with a Coach PIN and family PINs in the app; all of that is gone.
A `password` still on a team is ignored, and dropped the next time the team is saved.
A site set up before `TEAMS`, with one team named by its own settings, keeps that team
while `CALENDAR_KEY` (or the old `SITE_PASSWORD`) is set; the code itself opens nothing.

The **calendar feed** uses its own secret key in the URL (calendar apps
can't send the login cookie), so the feed works without anyone logging in.

---

## Run it locally

Requires Node 20+.

```bash
cp .env.example .env.local      # then edit it
#   AUTH_SECRET    = a long random string, and one sign-in provider's keys
#   ADMIN_EMAILS   = your own email
npm install
npm run dev                     # http://localhost:3000  ->  redirects to /login
```

In local dev (no Upstash configured) data is saved to `.data/team.json`.

---

## Deploy to Vercel

Vercel's filesystem is ephemeral, so production needs a real store — a free **Upstash
Redis** database (1 minute to create).

1. Push this folder to a GitHub repo.
2. In [Upstash](https://upstash.com) create a Redis database → copy its **REST URL** and
   **REST TOKEN**.
3. In [Vercel](https://vercel.com) → New Project → import the repo. Add environment variables:
   - `AUTH_SECRET` = a long random string, one sign-in provider's keys, and `ADMIN_EMAILS`
     (see "Account login and roles")
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from Upstash
4. Deploy, add a custom domain if you like.

First visit: sign in as a super admin and set a team up from Club admin.

---

## Deploying on Render instead (alternative)

A `render.yaml` blueprint is included. Two caveats vs Vercel: Render's **free** plan
spins the service down after ~15 min idle (30–60s cold start for the first parent to
open it — avoid; use the always-on starter plan), and `vercel.json`'s cron doesn't
apply — schedule the sync with cron-job.org hitting `/api/sync?key=CRON_SECRET` or a
Render Cron Job. Same env vars as Vercel. Upstash Redis works identically from Render.

---

## A development site (try a change before it goes live)

The real site deploys from `main`. A development site is a second copy of the app with
its own database: a change goes there first and is tried out, and only then reaches the
real site. Set with `APP_ENV=development`, it shows a strip across the top of every page
("Development site, for testing…") and **sends no emails about the schedule**, whatever
email settings it has (`lib/siteEnv.js`), so settings copied over from the real site
can't message families. Sign-in links are the only emails it sends, and, if you set
them up, the register interest emails from its copy of the public site (see
"FootballMGR's own address"): their subjects start "[Development site]".

It can run on Render, as below, or on Azure App Service (next section), with the real
site staying on Render either way.

Setting it up, once:

1. **A `dev` branch** on GitHub, made from `main`.
2. **A second Upstash database** (the free plan is plenty). Note its REST URL and token.
3. **A second Render web service** from the same repository, on the `dev` branch: build
   `npm install && npm run build`, start `npm start`. The free plan does for testing (it
   sleeps when idle and takes a minute to wake).
4. **Its settings:**
   - `APP_ENV` = `development`
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`: the new database's, never the
     real site's
   - `AUTH_SECRET`, `CALENDAR_KEY`, `CRON_SECRET`: new values (Render's Generate button)
   - `AUTH_URL`: the development site's own address
   - `ADMIN_EMAILS`: as on the real site
   - Sign-in by email link: copy `AUTH_RESEND_KEY` and `AUTH_EMAIL_FROM` as they are.
     Google or Microsoft sign-in: copy their ids and secrets, and add the development
     address's callback to the same app (`…/api/auth/callback/google` in Google Cloud,
     `…/api/auth/callback/microsoft-entra-id` in Microsoft Entra).
   - `ANTHROPIC_API_KEY`, for Ask, if wanted
   - `SITE_CLUB` = `olympic-fc`, to see a club's name and icon when the site is put on a
     phone's home screen (the development address is no club's), or `none` to see
     FootballMGR's. See "On the home screen". It picks the sign-in page too: the club's
     version with `olympic-fc`, www's without it (see "The sign-in page").
   - Leave out `RESEND_API_KEY` and `NOTIFY_EMAILS`. Set up no sync job, and leave the
     Dribl workflow's `SITE_URL` on the real site.
   - To try the register interest emails there: `REGISTER_INTEREST_EMAILS` and the four
     `M365_` settings, copied as they are (see "Email from Microsoft 365"). It still sends
     nothing about the schedule.
5. **Its data:** it starts empty. Sign in and set a team up from Club admin, as on the
   real site.

Then every change goes to `dev` first, and the development site updates by itself. When
it's right there, a pull request from `dev` to `main` puts it on the real site, and `dev`
is then brought level with `main` again. `CLAUDE.md` has the steps Claude sessions follow.

---

## The development site on Azure

The development site can run on Azure App Service in Australia East instead of Render.
GitHub Actions tests, builds and deploys it on every push to `dev`
(`.github/workflows/azure-dev.yml`), signing in to Azure with no stored password, and
the site sends its emails with no client secret (see "Email from Microsoft 365"). The
real site stays on Render. It costs a Basic (B1) App Service plan, billed by the hour
whether it is busy or not; the Azure pricing calculator gives the current price for
Australia East.

### 1. An Azure subscription, and who pays for it

Decide this first: a grant arrives as a subscription of its own, and anything built in
another would have to be moved into it.

- **Microsoft for Nonprofits.** A club registered as a charity or not-for-profit (in
  Australia, with the ACNC) can claim an Azure grant of US$2,000 a year. Check the club
  qualifies (learn.microsoft.com, "Microsoft for Nonprofits eligibility"), then sign in
  at nonprofit.microsoft.com with the Microsoft 365 admin account, register the club and
  wait for it to be verified. In the Nonprofit portal, activate the Azure grant offer
  with the same account: it becomes an "Azure Sponsorship" subscription in the club's
  Microsoft 365 organisation, renewed each year. Use it below.
- **Microsoft for Startups** isn't for clubs: it takes privately held, for-profit
  companies that make software of their own.
- **Pay as you go**, otherwise:
  1. Sign in at portal.azure.com with the Microsoft 365 admin **work** account, not a
     personal Microsoft account. The subscription then belongs to the club's Microsoft
     365 organisation, which email with no secret needs.
  2. Subscriptions, **+ Add**. If the organisation already has a billing account (it
     buys Microsoft 365 straight from Microsoft), choose it, plan **Microsoft Azure
     Plan**, name `FootballMGR Dev`. If not, the portal takes you to pay-as-you-go
     sign-up: country **Australia** (it bills in Australian dollars, and the country
     can't be changed later), the club's legal address and a card.
  3. **A budget**, since pay as you go has no limit: Cost Management, Budgets, **+ Add**,
     the subscription, monthly, about A$40, with emails at 50%, 80% and 100% (and 100%
     forecast) to the club's admin mailbox. A budget warns; it doesn't stop anything.

### 2. Set it up (Azure Cloud Shell, about 15 minutes)

Open shell.azure.com and choose **Bash** ("No storage account required" is fine, as
nothing needs keeping there), then:

    git clone -b dev https://github.com/damienmifsud/FootballManager.git
    bash FootballManager/scripts/azure/setup-dev.sh --subscription "FootballMGR Dev"

`--subscription` takes your subscription's name: `FootballMGR Dev` if you made it as
above, the grant's own name (often "Azure Sponsorship") if the club has one.
`az account list -o table` lists them; left out, the one Cloud Shell is on is used.

`scripts/azure/setup-dev.sh` makes:

- A resource group, a B1 Linux plan and a Node 24 web app: HTTPS only, TLS 1.2 or
  later, no FTP and no publishing passwords, always on (free on B1, so no waking up),
  logs kept. Its address is like
  `footballmgr-dev-<letters>.australiaeast-01.azurewebsites.net`, and comes back the
  same if the app is ever made again.
- Its settings: `APP_ENV=development` and `AUTH_URL` (its own address). Then it asks
  for the ones to copy from the Render development service: the development database's
  Upstash URL and token (never the real site's), `ADMIN_EMAILS`, sign-in, Ask. Secret
  ones are typed unseen; Enter leaves one out, or for `AUTH_SECRET`, `CALENDAR_KEY` and
  `CRON_SECRET` makes a new one.
- The identity GitHub Actions deploys as: a managed identity that trusts a job on this
  repository's `dev` branch, and may deploy to this one web app and nothing else.
- Email with no secret, if `scripts/m365/setup-mail.ps1` has made "FootballMGR server"
  (see "Email from Microsoft 365"). It asks for the mailbox address. If you gave the
  development site an app and mailbox of its own (`setup-mail.ps1 -AppName ...`), add
  `--mail-app "<its name>" --mailbox <its mailbox>`.
- The five GitHub Actions variables the workflow reads (`AZURE_CLIENT_ID`,
  `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_WEBAPP_NAME`,
  `AZURE_RESOURCE_GROUP`), none of them secret: set for you if `gh auth login` was run
  first, or printed to add under the repository's Settings, Secrets and variables,
  Actions, Variables. Until they're there, the workflow does nothing.

It asks before making anything that costs money, and is safe to run again: each step
looks first. Cloud Shell closes after 20 minutes without typing; just run it again.

### 3. Deploy it and move over

1. **The first deploy** is the next push to `dev` (ask a Claude session to make one), or,
   once this workflow is on `main` too, GitHub, **Actions**, "Development site on
   Azure", **Run workflow** on `dev` (GitHub offers that button only for a workflow on
   the default branch). From then on every push to `dev` deploys it, after the tests
   pass, and checks it answers.
2. Google or Microsoft sign-in: add the two callback addresses the script printed to
   the same apps as the Render development site's.
3. Open the address and sign in. Try a team page, `/connect`, and an assistant
   connected to the address plus `/api/mcp`.
4. When it all works, turn off **Auto-Deploy** on the Render development service, so
   `dev` goes only to Azure. Assistants connected to the Render address must be
   connected again at the new one.

**Good to know.** A request gets 230 seconds at most. Logs:
`az webapp log tail -g rg-footballmgr-dev -n footballmgr-dev`, or the portal's Log
stream. For a domain of its own, add it under the web app's Custom domains, then set
`AUTH_URL` to it. To take it all down: `az group delete -n rg-footballmgr-dev`; remove
the federated credential `footballmgr-dev-appservice-mail` from "FootballMGR server"
(Microsoft Entra admin center, App registrations, Certificates & secrets); and delete
the five `AZURE_` variables from the repository (Settings, Secrets and variables,
Actions), or every push to `dev` will try to deploy and fail.

---

## The live shared calendar

Subscribe URL (note the key):

```
https://YOUR-DOMAIN/api/calendar?key=YOUR_CALENDAR_KEY
```

This always reflects the current schedule — edit a game, and every subscribed calendar
updates on its next refresh.

- **Google Calendar:** Other calendars → **+** → *Subscribe to calendar* → *From URL*.
- **Outlook / Microsoft 365:** *Add calendar* → *Subscribe from web*.
- **Apple Calendar:** *File → New Calendar Subscription*.

Treat the feed URL as semi-private (anyone with the full URL incl. key can read the
schedule). Rotate `CALENDAR_KEY` if it leaks.

---

## On the home screen

A family can put the site on their phone's home screen, where it opens full screen from
its own icon like any other app. It is the same site: nothing comes from an app store,
and there is nothing to update.

- **iPhone or iPad:** in Safari, Share (it can be under the three-dots button) →
  *Add to Home Screen* → *Add*, leaving *Open as Web App* switched on.
- **Android:** in Chrome, the three-dots menu → *Add to Home screen* (it may say
  *Install app*).

The name and the icon follow the site (`lib/siteIdentity.js`):

| The site | Under the icon | In full | The icon |
|---|---|---|---|
| A club's own, `olympicfc.footballmgr.au` | Olympic FC | Olympic FC Team Hub | the club's crest in a circle, on white |
| Any other address | FootballMGR | FootballMGR | the white FM mark, on near-black |
| A development site | Dev site | "Dev · ", then the name in full | the same, on navy |

A site knows its club from its address: the label in front of `footballmgr.au` is matched
to the `site` of a club in `lib/clubs.js`. `SITE_CLUB` in the site's settings overrides the
address, for a development site or a club on a domain of its own. Set it to a club's key
from `lib/clubs.js` (`olympic-fc`), or to `none` for FootballMGR. Any other value is
ignored, so a typo can't change a live site's icon.

A new club needs its crest in `public/crests/` (512 px, safe to crop to a circle), an
entry in `CLUBS` with `site` set to its subdomain, and that subdomain pointed at its
deployment. The club's `name` is what sits under the icon, and a phone cuts a name off
at about 12 characters.

**An iPhone keeps the name and icon it was given.** A later change reaches that phone only
when the family removes the icon and adds it again, so check both on a real phone before
families are told.

A phone asks for the manifest (`/manifest.webmanifest`) and the icons (`/icons/…`) without
signing in, so both can be read signed out. They show only what the sign-in page already
shows: the site's name and crest. The full name is also the page title.

---

## FootballMGR's own address (www.footballmgr.au)

At `www.footballmgr.au` (and `footballmgr.au`, which Render sends to www), `/` is the
public site's overview. With it are six pages, one for each side of a team:
`/for/clubs`, `/for/teams`, `/for/coaches`, `/for/managers`, `/for/parents` and
`/for/players`. (Not `/teams`, which is the app's My teams page.) Anyone can open them,
and they show no team's data, only demo phones. The overview is also at `/welcome` on
every address, and the `/for` pages open on every address too. So on a development site,
look at `/welcome`. Every other page at www still needs signing in, as anywhere else.

**Built from the design canvas.** The pages come from the canvas "FootballMGR public
site", exported into `design/public-site-2026-12`. `scripts/public-site/convert.mjs`
turns each artboard into `components/site`, word for word, and its first lines say how
to run it again when the canvas changes. Don't edit the generated files by hand. The
phones work as they do on the canvas: each runs the canvas component's own logic, with
its demo data, and answers taps (Who's in, the planner, the Ask questions, the kit picker).
Nothing a visitor does on a phone is saved or sent.
The **register interest** form sends each entry to `/api/register-interest`
(`lib/registerInterest.js`). The site keeps it (in the app's own database, the newest
5,000) and emails a copy, and only then tells the visitor "You're on the list". If it can
be neither kept nor emailed, the form says it didn't go through and keeps what was
typed. Once it has gone through, the person who registered is emailed to say so, and
that there's no need to register again. Settings:
- `REGISTER_INTEREST_EMAILS`: who gets a copy of each entry (comma-separated). A reply
  goes straight to the person who registered.
- A way to send: FootballMGR's own mailbox in Microsoft 365, the four `M365_` settings
  (see "Email from Microsoft 365"), or `RESEND_API_KEY`, as for the change emails.
- Through Resend only, `REGISTER_INTEREST_FROM`: who the confirmation comes from, an
  address on a domain verified in Resend, like `FootballMGR <hello@footballmgr.au>`.
  Without it, the change emails' `NOTIFY_FROM` is used; with neither, no confirmation
  goes. (Resend's test sender can only write to its own account, so it can't send
  confirmations.) Through Microsoft 365, both emails come from `M365_MAILBOX`.
- `REGISTER_INTEREST_REPLY_TO` (optional): where replies to a confirmation go, else to
  its sender. Make sure one of the two is read: the confirmation says to reply to be
  taken off the list.

The confirmation holds none of the words typed into the form, only the role and number
of teams picked, since anyone can type anyone's address there. It goes to an address at
most once a day, however often it registers. One that couldn't be sent doesn't count, so
registering again can still bring it. Each entry leaves one line in the server's log,
`[register-interest] …`, saying whether it was kept and what became of the copy and the
confirmation, so an email that didn't come can be traced. The line holds no name or
address.

Without these settings, entries are still kept. The super admin downloads every entry as
a spreadsheet at `/api/register-interest` on the address they sign in at. One address
can send 5 entries in 10 minutes. At most 100 copies and 100 confirmations are emailed a
day; entries past that are still kept. There's no Privacy Policy page yet: the form's
fine print says what an entry is used for.

**Prices stay off** until the server has `SHOW_PRICING=1`. Without it, every page shows
its "coming soon" copy, and the priced copy isn't in the page at all. Set it and restart
the server (no code change) to show the prices.

**Search engines** may index `www.footballmgr.au` only. Its `/robots.txt` lets them in
and names `/sitemap.xml`. A development site or a club's address turns them away, and
its pages say `noindex`. A shared link shows the page's title and description over the
logo tile (`/share.png`). There are no analytics.

**Signing in works from either address.** Sign-in always finishes at `AUTH_URL`'s
address (on the real site, `olympicfc.footballmgr.au`), so someone who signs in at
`www.footballmgr.au/login` lands in their team at the club's address, exactly as if they
had started there. For Google and Microsoft that needs the one-time checks a sign-in
leaves in cookies to reach the club's address, so when `AUTH_URL` is a `footballmgr.au`
address they are kept for the whole domain (`lib/authCookies.js`). The sign-in itself
(the session cookie) stays with the club's address, as before: someone signed in there
who opens www sees the public site, and **Sign in** there finishes in their team.

**The sign-in page** (`/login`) has the public site's look: the canvas's two sign-in
artboards, `Login.dc.html` and `LoginClub.dc.html` (`components/site/SignInPage.jsx`, with
the card in `SignInCard.jsx`). Which one shows depends only on the address
(`lib/signInSite.js`), so it looks the same however someone arrives there:
- At `www.footballmgr.au`, and any address that isn't a club's: the site's header and
  footer, and an optional "Your club" list of the clubs in `lib/clubs.js` that have a
  `site`. Picking one brands the card in place, and "Change club" undoes it. Picking
  changes only the look: sign-in finishes at `AUTH_URL`'s address either way.
- At a club's own address: a slim top bar and footer, and the club on the card: its crest
  ringed in its `colour` from `lib/clubs.js`, its name and address, a band of the colour
  across the top and the email button in it (FootballMGR's green for a club with no
  `colour`). "About FootballMGR" goes to www's overview and "Not Olympic FC?" to
  `www.footballmgr.au/login`; on a development site both stay on it.

The card shows the sign-in form (Google and Microsoft when they're set up, a mobile
number for a code on WhatsApp when that is, and the email link), then "Check your email" once a link is sent.
A sign-in link used or out of date comes back as `/login?error=Verification`
(`pages.error` in `auth.config.js`), which shows "That link has expired", and "Send a new
link" goes back to the form. Any other `?error=` shows the form with "That sign-in didn't
work. Try again." Someone signed in who is on no team sees "No team for this email" at
`/`, with Sign out (a super admin viewing as them sees the view-as words), and a club or
super admin of a club with no teams yet sees "No teams yet", with the way to club admin.
My teams and the admin pages keep the app's own look (`components/AuthShell.jsx`).

The converter brings these artboards' styles into `fm.css` but not their markup, which
is written to match them. `test/signInCanvas.test.jsx` runs each artboard's own script
in every state it shows and compares the page with it, element by element, so after a
new export it says what changed. It compares what the canvas draws, not only its
template: the canvas puts each word it fills in (the club's name and address, the email)
in a `<span>` of its own, and its CSS can style those spans, as `.fm-si-club-t span` does
the club's name and address on the card. The page has the same spans.

---

## Email from Microsoft 365 (FootballMGR's own mailbox)

The site's emails (the register interest copies and confirmations, and the change
emails) can come from FootballMGR's own mailbox in Microsoft 365 rather than through
Resend (`lib/mail.js`). With these four settings, Microsoft 365 sends them and Resend
isn't used for them; without all four, Resend is used as before, and with only some of
them the server's log says which are missing. Sign-in links still go through Resend
(`AUTH_RESEND_KEY`).

- `M365_TENANT_ID`: the Microsoft 365 organisation's Directory (tenant) ID
- `M365_CLIENT_ID`: the app registration "FootballMGR server", its Application (client) ID
- `M365_CLIENT_SECRET`: its client secret
- `M365_MAILBOX`: the address the site sends from, like `hello@footballmgr.au`

The emails come from that mailbox under its own name ("FootballMGR"), and a copy of
each is kept in its Sent Items. `NOTIFY_FROM` and `REGISTER_INTEREST_FROM` are for Resend
only.

**The site can send from that one mailbox, and do nothing else in Microsoft 365.** The
app registration has no permissions in Microsoft Entra. Exchange Online gives it one
role, "Application Mail.Send", over a management scope that holds the mailbox with that
address (RBAC for Applications). So whichever mailbox has the address is the one the
site may send from: don't move the address to another mailbox, yours say. Never add
Mail.Send, or any other permission, to the app in Entra: a permission given there
reaches every mailbox in the organisation, past the scope.

**Setting it up, once.** `scripts/m365/setup-mail.ps1` makes the app registration, the
shared mailbox (free: a shared mailbox needs no licence) and the permission, checks with
Exchange that sending from that mailbox is all the app may do and that it can't reach
yours, and prints the settings. Run it in PowerShell 7.4 or later, as a Microsoft 365
admin:

    pwsh ./scripts/m365/setup-mail.ps1 -Mailbox hello@footballmgr.au -Owner you@yourdomain

On Windows, if PowerShell says running scripts is disabled, start it with
`pwsh -ExecutionPolicy Bypass -File ./scripts/m365/setup-mail.ps1` and the same
settings. It installs Microsoft's Exchange Online module for you, if it isn't there.

`-Owner` gets full access to the mailbox and can send as it, so it shows in their
Outlook. Sign-in to the shared mailbox's own account is blocked: no one needs it, as the
owner opens the mailbox from their own account. If the address is an alias on the
owner's own mailbox, the script moves it to the shared mailbox, and puts it back if the
mailbox can't be made. If it's nobody's address yet but the owner has others on the same
domain, the script stops before changing anything, in case one of those was meant: add
`-NewAddress` to make it as a new address and leave those where they are.

It signs in twice, to Exchange Online and to Microsoft Entra, each time with a code
entered at microsoft.com/devicelogin on any device within 15 minutes. Nothing changes
until both are done and what's there already is checked: who has the address, and what
the app may do already. (Its last check, with Exchange, comes after the changes, as it
checks them.) If your organisation's Conditional Access blocks signing in with a code,
as Microsoft's own policy "Block device code flow" does once it's on, the sign-in stops
with Microsoft's reason (AADSTS53003): leave yourself out of that policy while you run
the script (Microsoft Entra admin center, Conditional Access), then put yourself back.

The first time, Microsoft asks you to let "Microsoft Graph Command Line Tools" manage
app registrations for you: that consent stays on your account (under Enterprise
applications in the Microsoft Entra admin center) and gives the site nothing. It is safe
to run again: each step looks first, and changes only what isn't right. If it's stopped
while it moves the address off your mailbox, mail to the address may not arrive until the
script has finished: a few minutes later, run it again with `-NewAddress` added (the
address may be off your mailbox by then), and it carries on from wherever the address is
then. If that run says the address is new and then can't make the shared mailbox, no
mailbox has the address, and mail to it doesn't arrive until you add it back as an alias
of yours in the Exchange admin center. A second app (a development site's own, say) gets
its own mailbox and permission: run the script with `-AppName "<its name>"` (not
"FootballMGR", which is the first app's) and that mailbox's `-Mailbox`. If you rename the
app registration (to anything but "FootballMGR"), run the script again with `-AppName`
set to its new name: it gives the app the permission under that name, and says when the
one under the old name can go (the site sends with it until Exchange has applied the new
one) and how to remove it.

The script makes no client secret. Make one in the Microsoft Entra admin center
(Applications, App registrations, FootballMGR server, Certificates & secrets, New client
secret) and paste its value straight into Render, on the real site and the development
site. A secret lasts two years at most: make a new one before its date (on that page),
or the site's emails stop. Exchange takes 30 minutes to two hours to apply a change to
what the app may do, after the first run and after any run that changes it (the script
says when it has), and until then the site can still do what it could before.

A failed send is logged with Microsoft's reason, like `invalid_client` for a wrong or
expired secret, or `ErrorAccessDenied` for a missing permission, and the ids Microsoft's
support asks for: a sign-in's AADSTS number, trace id and correlation id, or Graph's
request-id and date. Microsoft's own message isn't logged, as it can quote an address.

**On Azure, with no secret.** On the development site on Azure, the site needs no client
secret: `scripts/azure/setup-dev.sh` gives the web app a managed identity and has
"FootballMGR server" trust it (a federated credential). The site asks Azure for the
identity's token and signs in as "FootballMGR server" with it, so Exchange still lets it
send from its one mailbox and no other. Its settings are `M365_TENANT_ID`,
`M365_CLIENT_ID`, `M365_MAILBOX` and `M365_MANAGED_IDENTITY_CLIENT_ID` (the identity's
client ID) in place of `M365_CLIENT_SECRET`; the script takes the secret off if it was
there. There's nothing to renew. A failed send is logged with Microsoft's code, like
`AADSTS70021` if the trust is missing. It works only on Azure: the real site on Render
keeps its secret.

---

## League fixtures (Squadi embed)

`/league` embeds the same Squadi widget the FQ website uses, pre-filtered via URL
parameters — the page has a **Set up** panel (saved for everyone on that team) where you
either build the link from filters or paste the full embed URL.

Each team has its own setup. A team that has not saved one shows the season's draw from
the club's set-up when its website link there is the team's Squadi fixtures page (see
"Setting a draw up from its link" below), and "Not configured yet." when there is
neither, rather than anybody else's draw. Above the draw, **Draws** lists every draw the
club's set-up has a link for (the season's, and each other competition's, wherever it
is), each with **Open the draw**. Only the original team falls back to the U8 Kangaroos White draw it
has always shown: the legacy owner (`legacyOwnerSlug` in `lib/store.js`), or the team
whose own Squadi sync IDs are that team's. If another team saved that default under the
old page, those ids are ignored when its setup is read.

The setup is read and saved only through its own narrow route (`/api/league`): coaches
only, it writes just that one key on the team document, it accepts a pasted link only if
it is an `https://` link on `squadi.com`, and it refuses a save from a page that was
opened for a different team. Whole-document saves never change it. The quickest way to
get the link is the panel's **Open the Squadi fixtures page**: choose the filters there
and copy the address bar URL.

Parameters Squadi accepts: `organisationKey` (FQ Metro is prefilled), `yearId`
(**2025 = 7, 2026 = 8**), `competitionUniqueKey` (changes each season), `divisionId`
(the age-group filter — a numeric id, or `All`), and optional `teamId` to pin one team.

**To pin Year 2026 + U8:** U8 is Coles MiniRoos. When FQ publishes the 2026 MiniRoos
draws, open their competitions page, choose the filters, right-click the widget →
Inspect → copy the iframe `src` (or the request URL in the Network tab) — it contains the
2026 `competitionUniqueKey` and the U8 `divisionId`. Paste into the Set up panel once;
every parent then sees the filtered view.

Note: this works on the website only — the chat-artifact sandbox can't iframe Squadi.
---

## "Ask" assistant (Q&A over your PDFs + live game data)

Signed-in parents and coaches get an **Ask** tab. Coaches load reference material
in Settings → Team knowledge (upload a PDF — the text is extracted in the browser —
or paste text). Questions are answered by Claude using ONLY those documents plus the
team's live data; it's instructed not to invent rules and to say when something isn't
covered.

The live data (`lib/askContext.js`) starts with **today's date in Brisbane**, so "this
week" and "the next game" mean what they should. Then every game, played and to come,
oldest first: its date and kick-off, the competition and round ("Season, round 7",
"Winterfest · Round 2", "Summer Fives · Semi Finals" for a finals round its draw names,
or by its competition alone), home or away and the
opponent, the ground, and the result (ours first), that it was called off, or that it's
coming up. A coming game also has when to arrive, the kit to wear, who is on each duty
the team has on (fruit, in goal, washing the jerseys, named as the duty cards name them:
"Sam S.'s family"), the week's focus and, in a competition played in a format of its
own, that format ("5 a side with a keeper, 2 halves of 15 minutes"). After the games: training and the team's other
dates, the season's record and the squad's size. Nothing else about anyone is sent: no
emails, phone numbers or birthdays. So "who's on fruit this week?", "what do we wear
against Wests?" and "where's Thursday's game?" are answered from the schedule itself.

Nothing about a program is built in: the rules Ask knows are the documents the coach
loads (an academy's rules, a tournament's), and a team is told its age group and
division and nothing more about its program. The chip asking how long the halves are
is answered from the match format set in Team settings, and otherwise by Ask from the
documents.

**Every question is kept, with who asked it**, for the super admin's **Club admin →
Questions** section (`lib/askLog.js`). That covers a question the assistant answers or
couldn't answer, and a quick question tapped from the chips, which is answered on the
phone. Each entry is:

- the question;
- the sign-in that asked it (a question kept from when teams had a shared code has
  none, and reads "Someone with the team code");
- what they were on the team at the time, as the Viewing-as chip says it ("Parent of
  Sam", "Head coach", "Player");
- the team and the time;
- how it was answered, and the assistant's answer itself. A quick answer isn't kept,
  being the team's own schedule read back.

A super admin viewing as someone is kept as themselves, with who they were viewing as.
The Ask tab tells everyone that the club can see the questions asked there and who asked
them. Each team keeps its newest 500 questions, and a team's questions go when the team
is removed. Keeping a question never holds up or fails an answer.

Requires `ANTHROPIC_API_KEY` (server-side; never sent to the browser). Optional
`ANTHROPIC_MODEL` overrides the model. Without a key the tab shows a friendly
"not configured" message. Document text is capped per request so a large rulebook
can't blow the context; keep it to a few key PDFs (scanned/image-only PDFs won't
extract — use a text PDF or paste the text).

---

## Connect an AI assistant (MCP)

People can use the site from their own AI assistant, by chat or by voice: Claude, ChatGPT,
Grok, Grok Bot, or anything else that speaks MCP (the Model Context Protocol). "Is Sam in for
Saturday?", "Mark Mia out of training on Thursday, she's sick", "Who's on fruit this
week?", "How many goals has Levi scored?" The assistant works **as the person who
connected it**: it sees only their teams, with the role they have there, and every
change goes through the same route code a browser uses, so it can do nothing their
login can't do on the site. A parent can answer only for their own child.

**What it can do now:** read the schedule, any game, training or event (kick-off,
arrive-by, venue, kit, result, duties, who's in), duties, the squad, season stats, the
team overview and the team's documents. Changes: replies (in or out, with a reason) and
duties (taking or handing back fruit and jersey washing; coaches also assign duties and
goalkeeper). A coach can also add a game, change or cancel one (a game from the league's
draw keeps the draw's day, time, opponent and venue), record a result with scorers,
assists and a report, add a player or change a name, number or position, change the
division or WhatsApp link, rate players and write their private note, pick who is in a
competition's squad, change team settings (what parents see, the match format, the season,
the usual kit), set the league page's draw link and fetch the fixtures again. Adding or
changing training sessions, lineups and match day, and club admin are still done on the
site.

**Deleting, and sign-in emails, wait for you on the site.** A coach's assistant can ask
to delete a game, a training (a weekly one goes for every week) or a player, or to add or
remove a parent's email or set a player's own, since those decide who can sign in. It
never does these from the chat: they wait, for 30 minutes, under "Waiting for you" on
/connect, and are made only when you choose Approve there, signed in as yourself. Text
other people wrote reaches an assistant, and a model can be talked into things, so the
yes for these comes from you on the site, not from the chat. If the game, training or
player has changed since it was asked, or the connection that asked has ended, nothing
is changed. A game from the league's draw can't be deleted (the next fetch would bring it
back): it can be cancelled.

These changes save the team's whole record, as the dashboard does, with its save number:
a dashboard page opened before the assistant's change can't then undo it. Its next save
is refused, the page reloads with the change, and the coach makes theirs again.

Nothing is changed straight from what you say: the assistant first says the change back
to you (the child, and the game or event with its day and time) and saves it only once
you say that's the one. A coach's change is read back with what it changes from and to,
and a short code: the assistant sends the code back, with the same details, only after
you say yes. If the details differ, or another coach has changed the same thing since, the
code no longer matches and the change is read back again instead of saved.

**Switching it on.**

- `MCP_ENABLED` = `true` turns it on, `false` turns it off. Left unset, it is **on for
  the development site only** (`APP_ENV=development`), so the real site sends nothing
  to any AI company until the club decides it should.
- Off, `/api/mcp`, `/oauth/...`, `/.well-known/oauth-...`, `/connect` and `/assistant`
  all answer 404, and no token works.
- `AUTH_URL` must be the site's own address: sign-in for assistants happens there.
- The address people give their assistant is that address plus `/api/mcp`, exactly
  (no final slash), e.g. `https://olympicfc.footballmgr.au/api/mcp`. `/connect` shows it
  with a Copy button and how to add it to Claude, ChatGPT, Grok and Grok Bot. A club's own
  address works too; for a club on a domain of its own, add the host name to
  `MCP_HOSTS` (comma-separated).

**Signing in.** An assistant that adds a server by its address (Claude's connectors,
ChatGPT's developer mode, Grok's connectors, Grok Bot, Claude Code, Grok Build) registers itself and
sends the person here to sign in and choose Allow (OAuth 2.1 with PKCE; apps register
by dynamic client registration or a client metadata document). The person chooses
whether it may make changes, and a club admin whether it may use that role. Its access
lasts a day and renews itself for up to 90 days of use; then the person allows it again.
Voice agents, bots and scripts that take a key instead (the xAI and OpenAI APIs,
ElevenLabs, Vapi, n8n) use a **personal token** made on `/connect`, for 30, 90 or 365
days, shown once, sent as `Authorization: Bearer <token>`.

**Grok and Grok Bot** are two apps. Grok (grok.com) adds the site under Connectors, New
Connector, Custom, and signs in with its own metadata document. Grok Bot (the agent app,
on the plans that include it: Premium, Super or Ultra on The X Subscription, a linked
SuperGrok or X Premium+, Grok Business, or a paid Cursor plan) adds it by asking a Bot to
add the MCP server, or under Connect apps, Add a custom connector, Remote HTTPS, then
Authenticate; it most likely signs in with Cursor's metadata document (Cursor runs its
sign-in), so the Allow page may name Cursor, and says why. Adding the site to one doesn't
add it to the other, unless Grok Bot has been linked under Grok's Connectors, which lets
the Bots use Grok's connectors. Tagging @bot on X doesn't work for accounts based in
Australia, and Grok's connectors are documented for grok.com and the Grok apps, not for
@grok replies on X. A bot built on the xAI API passes a personal token in its remote MCP
tool's `authorization` field; "Bearer" there is optional, as a doubled "Bearer Bearer" is
read as one.

**Ending it.** Each person sees their connections on `/connect`, with a Disconnect each.
A super admin can end every connection on the site at once from the same page. Each
connection may make 120 calls and 30 changes a minute. Every change an assistant
makes is logged (which connection, which team, what), as are new connections and
ended ones; refused tokens go to the server's log.

**Children's data.** What a person asks about goes to the AI company they chose, under
their own account with it, as anything they type there would. The tools send the
least that answers: no contact details or coach notes unless asked for, a reason for
being away only to a coach or about the person's own child, never the calendar key,
photos or video links. A team document is passed on marked as information to read,
not instructions to follow. Tell families in the club's privacy notice before
turning it on for the real site.

**On the development site.** The free Render plan sleeps after 15 minutes idle and takes
about a minute to wake, which can be longer than an assistant waits when it connects.
Open the site in a browser first, or keep it awake with a free scheduled ping (e.g.
cron-job.org, every 10 minutes, to `/robots.txt`). On Azure it is always on.

**Checking a site from outside:**

```bash
node scripts/mcp-smoke.mjs https://YOUR-SITE/api/mcp
MCP_TOKEN=fmgr_pat_... node scripts/mcp-smoke.mjs https://YOUR-SITE/api/mcp   # also lists the tools
```

### Apps for the club

Most assistants register themselves when they connect. Microsoft's don't: Copilot and
Copilot Studio want an app ID and secret made beforehand, and that app mustn't run out
(one that registered itself goes if it isn't used within a day, or for 180 days). A
super admin makes these on `/connect`, under **Apps for the club**: choose what it's for
(the return address is filled in), **Make**, and copy the ID and secret into Microsoft's
form. The secret is shown once; **New secret** makes another, and the old one stops at
once. The card lists the sign-in, token and refresh addresses Microsoft asks for too.

A club app never runs out, and the consent page says the club set it up. Each person
still signs in as themselves and chooses Allow, so it can do only what they can. One
ticked "may sign in without PKCE" (Copilot Studio's sign-in can't do PKCE) must send
its secret every time. Removing an app stops it signing anyone in or renewing a
connection; what it holds already runs out within a day.

### Microsoft Copilot and Copilot Studio

#### Microsoft Copilot for coaches

An agent in Microsoft 365 Copilot Chat, Teams and Outlook, for coaches and the committee
with accounts in the club's Microsoft 365. It needs no Copilot licence and no
pay-as-you-go: Copilot Chat comes with Microsoft 365, and an agent that only calls the
site is included. Each person signs in to Football MGR once, with their own account, so
the email on their Microsoft account must be the one they have here.

1. **The club app.** On `/connect`, Apps for the club, choose "Microsoft Copilot (Teams,
   Copilot Chat)" and Make. Keep the ID and secret to hand.
2. **Register it with Microsoft.** In the Teams Developer Portal (dev.teams.microsoft.com,
   Tools, OAuth client registration, Register client), signed in as a Microsoft 365
   admin:
   - Registration name: `FootballMGR Copilot` (`FootballMGR Copilot Dev` for the
     development site)
   - Base URL: the site's address plus `/api/mcp`, exactly
   - Restrict usage by org: **My organization only**; by app: **Any Teams app**
   - Client ID and secret: the club app's
   - Authorization endpoint `…/oauth/authorize`; token and refresh endpoint
     `…/oauth/token` (the site's address in front of each, as the card shows)
   - Scope `read write`; PKCE on
   Save, and copy the **OAuth client registration ID**.
3. **Build the agent's package:**

       node scripts/microsoft/copilot-agent.mjs --site https://SITE --reference-id ID

   (`--name "FootballMGR Dev"` for the development site; `--privacy` and `--terms` for
   the club's pages, which Microsoft shows.) It writes a zip from the templates in
   `microsoft/copilot-agent`, with an app ID worked out from the site's address, so the
   development site's agent never replaces the real one's.
4. **Upload it.** Microsoft 365 admin center, Agents, Settings: allow agents built by
   your organisation. Then Agents, All agents, **Add agent**, choose the zip; publish
   and deploy it to yourself first. Open Copilot Chat (m365.cloud.microsoft/chat),
   choose FootballMGR, ask "What's on for my teams this week?", Allow, sign in, Allow on
   the site. Then publish it to a coaches group or everyone.
5. **Changing it.** New or changed tools on the site need nothing done: Copilot asks the
   site for them. A changed package needs a higher `--version` and the new zip uploaded
   to the same agent.

Copilot asks before every change ("Mark Sam out for Saturday"), but not before reading.

#### Copilot Studio for coaches

Copilot Studio builds agents of its own, published to Teams and Copilot. It needs a
Power Platform environment linked to pay-as-you-go billing on the Azure subscription
(Copilot Credits, US$0.01 each; a call to the site uses about 5, an answer about 2).
Coaches with a Microsoft 365 Copilot licence use it without credits.

1. In copilotstudio.microsoft.com, a new agent (generative orchestration; turn off web
   knowledge). Tools, Add a tool, New tool, **Model Context Protocol**: the site's
   address plus `/api/mcp`, authentication OAuth 2.0.
2. Try **Dynamic discovery** first: it registers itself. If that fails, choose
   **Manual**: make a club app on `/connect` ("Copilot Studio tool") and give Copilot
   Studio its ID, secret, the authorization and token addresses (the refresh address is
   the token one) and scope `read write`. Create; Copilot Studio then shows a callback
   address (`https://global.consent.azure-apim.net/redirect/…`). Add that to the club
   app (Change, Return addresses) and save.
3. Open the tool and set **Credentials to use** to **End user credentials**, so each
   coach signs in as themselves; never the maker's.
4. New tools on the site take 12 to 24 hours to show in Copilot Studio.

#### Copilot Studio for parents

Parents have no account in the club's Microsoft 365, so their agent signs them in to
Football MGR itself:

1. A second agent, with **Settings, Security, Authentication, Authenticate manually**,
   service provider **Generic OAuth 2**, and a club app made on `/connect` with "Copilot
   Studio chat sign-in" (its return address is
   `https://token.botframework.com/.auth/web/redirect`; it signs in without PKCE):
   - Client ID and secret: the club app's
   - Authorization URL template `https://SITE/oauth/authorize`, query string
     `?client_id={ClientId}&response_type=code&redirect_uri={RedirectUrl}&scope={Scopes}&state={State}`
   - Token URL template and refresh URL template `https://SITE/oauth/token`, query
     string `?`
   - Token body
     `code={Code}&grant_type=authorization_code&redirect_uri={RedirectUrl}&client_id={ClientId}&client_secret={ClientSecret}`
   - Refresh body
     `refresh_token={RefreshToken}&redirect_uri={RedirectUrl}&grant_type=refresh_token&client_id={ClientId}&client_secret={ClientSecret}`
   - Scope list delimiter `,`; scopes `read write`; require users to sign in
2. Topics that call the site: for each ("Next games", "My duties", "Mark my child
   in or out"), a Send HTTP request node, POST to `https://SITE/api/mcp`, headers
   `Authorization` = `"Bearer " & System.User.AccessToken`, `Content-Type` =
   `application/json`, `Accept` = `application/json, text/event-stream`, body like
   `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_schedule","arguments":{}}}`.
   In "Mark my child in or out", a reply saves only when its `event` is a ref. Any
   other words are answered "Not saved yet", naming the game or event found with its
   ref: ask the parent whether that's the one, and on yes send the request again with
   that ref as the `event` (and no `from` or `to`). If it names several, send one
   reply per ref, each with the child it names as the `player`. A ref is one child's
   event; an answer that says a ref is another team's names that child's own event and
   its ref, to ask about the same way. Send days as the parent said them ("tomorrow",
   not a date worked out), and use `from` and `to` only when they mean every event on
   those days.
3. **On the site.** Channels, Web app (or Custom website): copy the address in the
   embed code's `src`, and set `COPILOT_STUDIO_CHAT_URL` to it. Signed-in families then
   find the chat at `/assistant`, and `/connect` links to it. Only an https address at
   microsoft.com is taken.

WhatsApp isn't possible for now: Copilot Studio's WhatsApp channel goes through Azure
Communication Services, which takes no new WhatsApp connections since 23 October 2026.
Send families the `/assistant` link instead.

### VS Code and GitHub Copilot

GitHub Copilot's agent mode in VS Code (and Visual Studio) uses MCP servers too. Add the
site to `.vscode/mcp.json` in a project, or to the user settings (MCP: Open User
Configuration):

```json
{ "servers": { "footballmgr": { "type": "http", "url": "https://SITE/api/mcp" } } }
```

Start it from the file's Start link; VS Code registers itself and opens the site to sign
in and Allow. Claude Code: `claude mcp add --transport http footballmgr https://SITE/api/mcp`.

The code is in `app/api/mcp` (the endpoint), `lib/mcp/tools` (what an assistant can do),
`lib/mcp/oauth.js` and `app/oauth` (signing in), `app/connect` (the page),
`lib/mcp/clubApps.js` (apps for the club), `microsoft/copilot-agent` and
`scripts/microsoft` (the Copilot agent), and `app/assistant` (the club's chat).

---

## Account login and roles (Google / Microsoft / magic-link)

`AUTH_SECRET` switches sign-in on, and the site needs it: until it is set nobody can
sign in. Each provider activates only when its keys are present, so you can start with
one. This is a beta of Auth.js v5; test a change to it on the development site first.

### Providers

**Magic-link (easiest first step):** add `AUTH_RESEND_KEY` + `AUTH_EMAIL_FROM`
(Resend account, verified domain). Parents type their email, click the link, done.
Requires the Upstash adapter (already wired) to store the one-time tokens.

**Google:** Google Cloud → Credentials → OAuth client (Web). Redirect URI
`https://YOUR-DOMAIN/api/auth/callback/google`. Set `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`.

**Microsoft:** Entra ID → App registrations. Redirect URI
`https://YOUR-DOMAIN/api/auth/callback/microsoft-entra-id`. Set the three
`AUTH_MICROSOFT_ENTRA_ID_*` vars.

**A mobile and a code on WhatsApp:** the person types their mobile, gets a 6-digit code
on WhatsApp, types it, and is signed in as the email beside that mobile on their record:
a parent or guardian's row on a player, or a row on the team's staff list. Nothing new
is kept on a record; the mobile and email coaches already enter are what it reads
(`lib/mobileSignIn.js`). On the card it becomes the main button, with the email link
under it. This part of the card isn't on the design canvas yet.

It needs a WhatsApp Business account, which only the club can set up with Meta:

1. At business.facebook.com, a business portfolio for the club, **verified** (Meta asks
   for the club's registration documents).
2. At developers.facebook.com, an app of type Business with the **WhatsApp** product, and
   a phone number added to it that is not already on WhatsApp (not a coach's own). Copy
   its **Phone number ID**.
3. In WhatsApp Manager, Message templates: a template in the **Authentication** category
   with the **Copy code** button, named like `sign_in_code`, in English. Meta writes its
   words. Wait for it to be approved.
4. In Business settings, System users: a system user with the app and the WhatsApp
   account assigned, and a token for it that **never expires**, with
   `whatsapp_business_messaging`.

Set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_TEMPLATE` (the template's
name). Optional: `WHATSAPP_TEMPLATE_LANG` (`en` unless set, like `en_GB` if the template
was made in that), `WHATSAPP_API_VERSION` (Meta's Graph API version, when the built-in
one grows old) and `WHATSAPP_CODES_PER_DAY` (300 unless set). Meta charges for each
code, so they are capped: 3 to one number and 10 from one address in 15 minutes, and the
day's cap for the whole site. A code works once, for 10 minutes, with 5 tries. A code
that can't be sent is logged with Meta's error code, never the number.

**Who can sign in with a mobile.** Coaches write the rows, so a row must not hand a
mobile more than a coach could already give it. A mobile signs in only when everything
its email can reach is on a row that names the same mobile:

- the mobile is beside exactly one email across the club;
- that email is not a super admin's or a club admin's, and has no role given at `/admin`;
- every place the email holds is backed by the mobile: a coach's by a staff row on that
  team with both, a parent's by a guardian row on that player with both. So a parent of
  two children needs the mobile on both records, and a coach named only in the team's
  `coachEmails`, or a player with their own email, signs in with the email.

When someone says no code came, the super admin, signed in, opens
`/api/sign-in-code?mobile=0412345678`, which says whether that mobile can sign in and,
if not, why.

Anyone this leaves out is sent no code and signs in with their email as before; the
page says the same thing either way ("If 0412 345 678 is on a team, we've sent it a
code"), so it can't be used to find out whose numbers the club holds. It is checked
again each time the session is read, within half a minute: taking a mobile off a record
ends that mobile's sign-ins, and so does the email gaining access the mobile isn't
beside. An AI connection made from such a sign-in ends the same way. Numbers are read
as Australian unless written with a country code.

Sign-in with a mobile finishes at the address the code is typed at, so at
`www.footballmgr.au` the card takes the number to `AUTH_URL`'s address first
(`/login?mobile=`), where the person taps **Send me a code on WhatsApp** again.

`AUTH_URL` should be your site URL.

### Roles

Roles are resolved from the signed-in email in
`lib/directory.js`, from most to least access:

- **Super admin** — the emails in `ADMIN_EMAILS` (comma-separated, no quotes). A super
  admin has coach access to every team, including teams added later (opened from club
  admin when it is not one of their own: see My teams below), and is the only role
  that can open `/admin`: club access control, the team wizard, league sync, managing
  club admins, setting per-person per-team overrides, and **View as** any user
  (read-only, marked by an orange banner). Super admins are immune to overrides.
  **Set this first** — with no `ADMIN_EMAILS` nobody can reach `/admin`.
- **Club admin** — the emails in `CLUB_ADMIN_EMAILS`, or added at `/admin`. View-only
  on every team (opened from club admin): reads everything, writes nothing to team
  data. Can open `/admin` to
  create and edit teams in the wizard (not delete them, and no access control). Typical
  use: the club's technical director.
- **Coach** — either listed in the team's `coachEmails` (in the `TEAMS` JSON or set in
  the `/admin` wizard), **or** any row on the team's staff list that has an email.
  Head coach, Assistant coach and Manager are titles shown in the app; the rights are
  the same coach-level access.
- **Parent** — the emails on their child's player record (Majestri import, the wizard
  roster, or the Squad tab). Parents read the team with redactions — no ratings, no player positions, lineup
  rules, coach notes or other families' contacts, and game plans / match records only
  as far as the coach's **Parents can see** switches allow — and write only their own
  children's RSVPs.
- **Player** — the player's *own* email on their own record (Squad tab, player editor,
  **Player's own email**). A player signs in as themselves and gets exactly what a parent
  gets, for their own record: they read the team with the same redactions and reply for
  themselves. It is meant for adult teams and older players; leave it blank for a young
  player, whose parents reply for them. Someone who plays alongside their child holds one
  role there for both ("Player and parent of Leo"). See
  [Player logins](#player-logins) below.
- **Overrides** (`/admin`) — per email, per team, force coach, parent, viewer or
  blocked. Overrides never apply to super admins. The parent override keeps a player to
  their own record in the same way it keeps a parent to their children.

### Who can do what

The same table is shown on `/admin` (data in `lib/roleMatrix.js`). "Coach" covers
assistant coaches and managers on the staff list too. A player signed in with their own
email is the same column as a parent, for their own record: "Own family" means a
parent's children and, for a player, themselves.

| Feature | Super admin | Club admin | Coach | Parent or player |
|---|---|---|---|---|
| **See** | | | | |
| Fixtures, results, calendar, training, duties | Yes | Yes | Yes | Yes |
| Squad list, photos, goals and assists | Yes | Yes | Yes | Yes |
| Parents' contact details | Yes | No | Yes | Own family |
| Player ratings and coach notes | Yes | No | Yes | No |
| Player positions (GK, DEF, MID, FWD) | Yes | No | Yes | No |
| Lineup rules | Yes | No | Yes | No |
| Game plan before kick-off | Yes | If the coach allows | Yes | If the coach allows |
| Live lineup and clock on game day | Yes | If the coach allows | Yes | If the coach allows |
| Match record and minutes played | Yes | If the coach allows | Yes | If the coach allows |
| Session plans on a training | Yes | No | Yes | No |
| Ask the team assistant | Yes | Yes | Yes | Yes |
| Calendar subscribe link | Yes | Yes | Yes | Yes |
| **Do** | | | | |
| Reply In or Out for games and training | Anyone | No | Anyone | Own family |
| Duties: fruit, jerseys and the goalkeeper | Yes | No | Yes | Own family |
| Edit fixtures, scores, squad, staff, team details | Yes | No | Yes | No |
| Set the game plan and run the live match | Yes | No | Yes | No |
| Settings: parents can see, match format, home shape, lineup rules | Yes | No | Yes | No |
| Rate players and write coach notes | Yes | No | Yes | No |
| Put a session plan on a training, choose the week's focus, add a session of their own | Yes | No | Yes | No |
| Sync fixtures now | Yes | No | Yes | No |
| Add web pages and PDFs to the assistant's knowledge | Yes | No | Yes | No |
| League page setup | Yes | No | Yes | No |
| Switch team or role, sign out | Yes | Yes | Yes | Yes |
| **Club** | | | | |
| Open `/admin` | Yes | Yes (wizard and this table) | No | No |
| Create and edit teams (the wizard) | Yes | Yes | No | No |
| Add, hide and delete the club's session plans | Yes | Yes | No | No |
| People: every login and what it is attached to | Yes | No | No | No |
| Add or remove club admins | Yes | No | No | No |
| Per-person per-team overrides | Yes | No | No | No |
| View as any user (read only) | Yes | No | No | No |

"If the coach allows" follows the team's **Parents can see** switches in Settings. A
coach who is also a parent gets exactly the Parent or player column while wearing the
parent hat.
Every visit still refreshes Squadi and Majestri fixtures quietly for everyone (a draw on
Dribl is refreshed when a coach visits); only the manual "sync now" is coach-level. Duties: coaches assign or clear any duty; parents and players claim fruit or
jersey duty for their own family (never the goalkeeper) and can hand it back. Every duty write goes
through its own narrow route (`/api/duty`), so a claim never touches the rest of the fixture.

**Auto-assign.** On the Duties screen a coach has an Auto-assign button for each duty
that's on. It fills every empty slot in the games still to come, down the squad in
shirt-number order (players with no number last), wrapping round, carrying on from
whoever had that duty last. It skips a player who replied Out, a guest outside their
dates, and anyone not in that game's competition squad. Slots already taken stay as
they are (`lib/dutyRotation.js`).

**Auto-assign or volunteers.** For each duty the coach chooses, on the Duties screen,
how it is filled: Auto-assign (above), or Volunteers. A duty asked of volunteers shows on
the In / Out sheet for each game: "We'll do it" (or, for in goal, "Sam will") while
nobody has it, which claims it and replies In; once someone has, the others see who has
volunteered and can't take it; the family that has it can hand it back there. With in goal
asked of volunteers, a family may put its own player in goal (otherwise only a coach
picks the keeper). The choice is kept in `team.dutyModes` through `/api/team-settings`.

**One keeper a game, or one each half or third.** With Goalkeeper duty on, the coach also
chooses on the Duties screen how long a keeper plays: The whole game (as it was), or Each
half (the word follows the team's format: half, third or quarter). With a keeper each
period, every game has an In goal turn for each of its periods, shown as "In goal · 1st
half", "In goal · 2nd half": each is assigned, auto-assigned, volunteered for and handed
on after an Out reply like a duty of its own, and nobody is auto-assigned two turns in
one game. The planner starts each period with that period's keeper, and a keeper changed
at the start of a period in the planner goes back to that period's turn. Both choices
(auto-assigned or volunteers, and whole game or each period) are also asked under
Goalkeeper duty in the team form. Kept as `team.dutyModes.keeper` (`"game"` or
`"period"`); the first period's keeper is `fixture.gk` as ever and the later periods'
`fixture.gk2` to `gk4` (`lib/dutyRotation.js`).

**Replies needed.** The first card on a family's Home lists the replies it still owes for
the next seven days, one row for each of its players' games and training with no In or
Out yet, each with a Reply button. A reply the coach or manager gave for them counts, and
the card goes once nothing is owed (`lib/outstanding.js`).

**Sharing to the team's WhatsApp group.** The site never posts to WhatsApp itself: a
coach's Share to WhatsApp button copies the message and opens WhatsApp with it, to pick
the group (Copy message only copies). Each message ends by asking people to log in to
Football MGR, with the team's link. Duties has one for each game still to come and one
for the roster. The weekly reminder ("please update your availability for this week's
training and games", with the week's events) leads a coach's Home on a Sunday and Monday
until it's shared from that device, and sits at the foot of Home the rest of the week;
it isn't shown in a week with nothing on (`lib/dutyShare.js`).

**When someone on duty replies Out.** An Out reply for a game still to come hands on any
duty that player holds there, without moving anyone else's planned turn: the stand-in is
the player due at the end of the rotation (next in squad order after whoever has the
last planned game), brought forward early. A later auto-assign passes over them once, so
the rotation stays even. The Duties screen flags the slot ("Moved from Sam S.'s family,
who replied Out") and a coach sees a banner on Home until they set that duty
themselves. If nobody can take it, the slot is left empty and flagged for the coach. A
duty asked of volunteers isn't handed to anyone: it is freed for the next volunteer and
flagged the same way.
The site emails the family now holding the duty, the family who replied Out, and the
coaches (`coachEmails` and staff with an email), through the site's email settings
(`lib/dutyNotify.js`). A development site never emails, so on dev the flag, the banner
and the toast show it.

### My teams, roles, and running the club

One email can hold more than one role on the same team (a coach whose child plays
there) and be on several teams. There are three levels, and a person can be at any of
them at once:

- **Club**: the super admin and club admins. They create teams and manage access, and
  can open any team when they need to.
- **Team**: the staff (head coach, assistant coach, manager). They run their own team.
- **Squad**: players and their families. A parent replies for their own child, and a
  player with their own login replies for themselves.

**My teams** (`/teams`) lists the teams a person is on *themselves*, each with their
roles there as pills ("Assistant coach", "Parent of Leo", "Player"). Someone on one team
goes straight into it; someone on several lands on My teams and picks.

**Both teams together.** A family on two or more teams (a child in each, or a parent's
own team and their child's) also gets them together on My teams: **Coming up** lists the
next two weeks across those teams by day, each event with its team, and a reply button
for each of the family's own players. A reply is given right there, for whichever team it
belongs to. **Together** or **One team at a time** is the family's choice and is
remembered; the team cards below always open a single team.

- The list is the family's view whatever role the person is otherwise acting in: a coach
  who is also a parent sees their children's events there, not the squad's.
- It carries only what a parent on each team already sees (opponent, date, time, place,
  round) and the family's own replies (`GET /api/family`, `lib/familyWeek.js`).
- A reply from it names its team (`teamSlug` on `/api/rsvp`). A reply that names its
  team is always answered as the parent on that team, and a team the login is not on is
  refused, so naming a team can never do more than the family's own reply could.
- A player left out of a competition's squad, a guest outside their dates and a
  cancelled game are not asked, the same as inside the team.

Running the club is not the same as being on every team in it. A super admin's coach
access to a team they hold no role on, and a club admin's view of it, are **club-level**:
the access is exactly as described above, but those teams are not listed under My teams.
They are opened from **Club admin** (Teams, then Open), which My teams links to. A super
admin who is on a team's staff reads as that role there ("Assistant coach"); "Super
admin" is the label only where they hold no role of their own.

Inside a team, the chip in the header shows the current role. Tapping it opens **Viewing
as**: the person's roles on this team (tap one to switch), **Team settings** for a coach,
**Switch team** back to My teams, **Club admin** for the people who run the club, and
**Sign out**. Nobody is asked to choose a role up front: a team opens in the strongest
role held there.

**Club admin** (`/admin`) has five sections for a super admin:

- **Teams**: the team wizard (create, edit, open any team) and the league page link.
- **People**: everyone with a login and everything each is attached to, one card per
  person with their roles as pills ("Assistant coach · U9 Reds", "Parent of Leo · U9
  Reds", "Player · Fast Fives", "Club admin"). Search by name, email, role or team. Open
  a card to set that person's role on a team (Coach, Parent or player only, View only,
  No access, or **As listed** to go back to the team's own lists), add them to another
  team, make them a club admin, or view the site as them. Roles themselves come from each team's staff list
  and the emails on its players' records; nothing on a roster is edited from this
  page. It holds every family's email address, so club admins do not get it.
- **Logos**: the club logo library (below).
- **Questions**: every question asked on the teams' Ask tabs, newest first, or one
  team's. Each shows who asked it (the club's name for them where it has one, what they
  were on the team, and their email), the team, when, and how it was answered, with the
  assistant's answer folded under it. Club admins do not get it: it holds what families
  asked and who they are.
- **Access**: view as a user, the club admins list, every per-team override in one
  place, and the who-can-do-what table.

A club admin sees the team wizard, the role table and the league link on one page.

### Setting up a team

**Add a team** (on an empty club, **Set up the first team**, with a list of what helps to
have to hand) walks through the questions in the order they come up, one step at a time.
Only the name is needed; every other step can be skipped. Team, Coaches, Fixtures and
Extras can be filled in later with **Edit**; players and training are added in the team
itself, on its Squad and Calendar tabs. The numbered steps at the top go straight to any
step, and nothing typed in one is lost by moving to another.

1. **Team**: its club first, then its age group (U8 to U16, which sets how it plays to
   begin with, said under the chips), its division (shown on the team's home screen, and
   used to find the team's draw) and its name.
   - **Club** is typed, with the clubs built into the app offered underneath as it is
     typed (the arrow keys and Enter work too). Picking one decides the logo the team
     shows, when the app has that club's crest (it is shown beside the name), and fills
     in its kit colours on the Extras step. A club that isn't listed can be typed in
     full: the team then shows its initials until a logo is added. The list is
     `CLUB_DIRECTORY` in `lib/clubDirectory.js`, the one place to add a club.
   - **Team name** is suggested from the club, age group and division ("Brisbane City FC
     U10 FQA2") until a name is typed in the box, which is then the team's. It needs at
     least two letters or numbers in it, as the team's ID is made from it.

   The season is not asked: a new team is set up for 2027, 1 January to
   31 December, and the step says so. (The year is `SEASON_YEAR` in `lib/teamSetup.js`,
   the one place to change each year.)
2. **Coaches**: the staff list, up to six people. Everyone given an email here can sign
   in and coach the team. Families see each person's name and title, and can call,
   WhatsApp or email them on the mobile and email given. **Coach logins not on the staff
   list** takes any other coach emails, which families don't see.
3. **Fixtures**: the link to the team's fixtures page on Squadi, and a row for each
   other competition (Squadi, Dribl or Majestri), each read back as it is pasted. A link
   typed out rather than pasted is read with **Read link**; until then, a row with no
   draw says no games come in from it. A club admin who changes a draw's link takes the
   old draw away with it, so the new link is the draw once it is read; a draw the site's
   owner entered by hand stays when a link to another site is added. The main league's
   scores are entered by the coaches; another competition can take its scores from its
   draw. Draws not out yet are added later with Edit.
4. **Players and families**: the Majestri export or a pasted list. Parents' emails come
   with it, so families can sign in.
5. **Training**: weekly sessions, up to seven, on the team calendar and every family's
   subscribed one. A day with no start time isn't kept.
6. **Extras**: the kit (the colour of the home kit and of the away kit, and which of
   them the team usually wears), duties and features, what parents see, the team's
   logo, and the WhatsApp link on the team's home screen. Each starts with a default.
   The kit colours come from the club when it is one of those in Football Queensland's
   kit register, and either can be changed. The team's logo is not asked for when the
   app has the club's crest and the team has no logo of its own.
7. **Check and create**: what the team will be set up with, a **Change** button for each
   part, and a warning when no coach has an email (nobody could sign in to run it) or a
   draw is added that no games can come in from yet.

**Create team** and **Save changes** are never greyed out: pressed with something
missing or wrong, they say what it is, with **Go to** the step it is on. Once it is
created the page says who can sign in now (the coaches by name, how many families),
whether games will come in and from which draws not yet, what is still missing, and where
everyone signs in, with **Open** for the team. Editing a team shows the Team, Coaches,
Fixtures and Extras steps, with **Save changes** on each. A team set up before clubs
were asked for has none: its Club box is empty and can stay that way, and nothing about
it changes until one is given. An edit never changes the team's name by itself, and
changes its kit colours only when its club is changed to one in the kit register (and
no colour was picked by hand in the form). An edit leaves the team's
season as it is: the Team step says which it is (or that the team follows the calendar
year), and the coach changes it in Team settings.

A team starts with its age group's format, which its coach can change in Team settings:

| Age group | Players a side | Game |
|---|---|---|
| U8, U9 | 7 with a keeper | 2 x 20 minutes |
| U10, U11 | 9 with a keeper | 2 x 25 minutes |
| U12 | 9 with a keeper | 2 x 30 minutes |
| U13, U14 | 11 with a keeper | 2 x 30 minutes |
| U15, U16 | 11 with a keeper | 2 x 40 minutes |

U6 and U7 are not offered: they play in-house games, with no draw to find. A team already
saved as U6 or U7 keeps its age group, which shows as a chip of its own on Edit.

A team saved as U12+ before (how U12 was offered then) shows U12 chosen on Edit, and is
saved as U12 when its form is saved. Its match format stays as it was until then, and
after it if the coach had set one or it was the 7 a side one it began with.

In the team list, **No fixtures yet** marks a team no games come in for, and **Draw not
connected** one with a link to a draw's page on Squadi, Dribl or Majestri that nothing
was read from (a link kept when its read failed, or a club admin's Dribl link whose draw
couldn't be read): **Edit** and **Read link**, or the site's owner entering the draw by
hand, connect it.

Some of the setup is for the site's owner only, so a club admin never sees it: the team's
ID and where it is defined, **Remove**, the calendar link and key, **Suggest** (the AI lineup, which the
owner pays for), a draw's IDs or Dribl request typed by hand, and what a Dribl link says
about the opposition's logos (the club logo library, below) and the shape of Dribl's
answer. The server holds the same lines: a club admin's request can't set a
calendar key, turn Suggest on or choose who has it, and the team list sent to a club
admin carries no keys. (A club admin who opens a team can still copy its
calendar subscribe link from the team itself, as anyone in the team can.) Nor can the
whole-document save behind the team's own pages (`/api/data`) change who has Suggest:
that is only ever set here.

A team's ID is made from its name when it is created (cut to 40 characters), and never
changes. When a team set up under another name already has that ID (one renamed since,
or a long name that differs only after the cut), the new team gets the same with a
number on the end (`u9-blue-2`); a team already set up under the same name is refused.
The super admin sees the ID on the Team step. Changing a team's age group with Edit
changes how it plays too, unless its coach has set a format of their own.

Re-creating a team that was removed with its data kept brings that data back, and the
page says so. A team given a numbered ID comes back for the name it was set up under,
whatever its coach has called it since, and never for the name its ID makes: `U9 Blue 2`
doesn't bring back a `U9 Blue` kept at `u9-blue-2` (renamed `U9 Blue 2` in the setup, it
becomes that name's). A long name brings back only kept data with the same name.
Otherwise the new team takes a numbered ID, as above. The kept team takes the name, age group and season
given on the Team step; the staff, players, training and extras entered in the other
steps are not used, and the page says that too. Brought back by a club admin, Suggest is
off until the site's owner turns it on again.

The choice is stored in the `team_slug` and `act_as` cookies and re-validated on every
request: a cookie can only narrow what the person is entitled to, never widen it. The
home page and every API route resolve the team with the same rule (`resolveTeamSlug` in
`lib/hats.js`), so what a page shows and what its data routes serve cannot differ.

### Player logins

A player gets a login of their own when a coach puts the player's own email on their
record: Squad tab, open the player, **Edit**, **Player's own email**. Nothing else is
needed. The next time that address signs in, it lands in the team as **Player**.

- **What they can do** is what a parent can do, for themselves only: see the team, reply
  In or Out for their own games and training, take or hand back fruit or jersey duty in
  their own name, and see their own contact details. They never see a team-mate's email,
  another family's contacts, ratings or coach notes.
- **Who it is for:** adult teams and older players. For a young player leave the field
  blank and keep the parents' emails under Parents / guardians; the parents reply for
  them. Adding a child's own address is the club's decision to make with the family.
- **One login, one player.** An address that is already another player's own email in the
  team is refused. An address a family shares belongs under Parents / guardians.
- **Who sees the address:** the coaches, the player, and that player's parents. It is
  removed from the team document before it is sent to anyone else.
- **A player who is also a parent or a coach.** A child in the same team rides on the same
  role ("Player and parent of Leo"), so there is nothing to switch to reply for both. A
  player on the staff list holds two roles, Coach and Player, and opens the team as coach.
- **Taking it away:** clear the field and save. That address is refused from its next
  request on.
- The words change with the role: a signed-in player reads "You", "Your reply" and
  "You're in for Saturday" where a parent reads their child's name.

Under the hood a player's own email gives a `player` membership (`lib/directory.js`),
which sits under the same family hat a parent wears (`lib/hats.js`, `selfIds` marks the
record that is the person themselves). Every rule written for a parent keys on that
hat's player ids, so there is no second set of checks to keep in step.

### Prerequisites and notes

- Parent emails must be on the player records (the Majestri import captures them; or
  add them in the wizard roster or the Squad tab).
- A player's own email is typed in by a coach, one player at a time (the Majestri file
  has no column for it). See Player logins above.
- Coaches need an email in `coachEmails` or on the team's staff list.
- **Player names:** the Majestri import keeps each player's full name. The whole team
  sees it in the squad list and on the player's page; tight spots (replies, duties, the
  planner, birthdays) use the short form, first name and initial ("Levi H."). Coaches
  can edit both in the player editor.
- **Importing players:** Squad tab, **Import player list**: upload the Majestri CSV or
  paste it. Importing a list again updates the players already in the squad instead of
  adding them twice, which is also how to fill in last names on a squad that was
  imported before they were kept.
- **Importing staff with them:** the same file's Coach, Assistant Coach and Manager rows
  are read back as the team's staff, each with what will happen, and come across with the
  players in one save unless you switch them off. A staff member with an email can sign
  in and edit the team, so the rules for that address are strict:
  - It is taken only from the row's primary contact, and only when the file says that
    contact *is* the person (the same name, or no name). Any other address on the row is
    ignored, and someone whose contact is another person comes in without a login.
  - Someone already on the staff list is matched by email, by name, or by the first name
    they were typed under ("Pat" for Pat Lane, when only one row could be them). Only
    their blank details are filled; nothing they have is replaced, and the read-back says
    which row they were matched to.
  - The file's "Coach" becomes the team's Head coach unless it already has one.
  - Nothing else about a staff member is kept: no date of birth, no gender.
  When creating a team in the wizard, the same rows are offered under Players and
  families: **Add them to the coaches** fills the staff rows in the Coaches step, which
  stay editable.
- **Importing a season's results:** Results tab, **Import results** (coaches only). For a
  season whose draw keeps no scores: Squadi shows every game of a MiniRoos-age season as
  an unconfirmed 0-0, and the sync never takes a season's scores. Paste one game per
  line, the round and the score with ours first (`R1 4-6`), or that it was rained out
  (`R6 rained out`, also washed out, cancelled, abandoned or called off). Each line is
  matched to the season game of its round, so a game moved for weather still finds its
  result. It is never matched to another competition's game or a carnival's. Every line
  is read back before anything is saved:
  - the game a line matched and what it will do;
  - a line naming another opponent, or saying W, L or D against its score, is left out;
  - a game that already has a score keeps it.

  A scored game is saved as played and a rained-out game as cancelled. Goal scorers are
  not part of it.
- **Importing training and games:** Calendar tab, **Import training**, or Results tab,
  **Import games** (coaches only; both are also in Team settings under Import & data).
  Upload a CSV or paste a list. The sheet reads it back before anything is saved: how
  many, the dates they cover, how the first one was understood, and any rows it
  skipped with the reason.
  - *Training:* columns `Date, Start, Finish, Title, Venue, Notes`, in any order.
    `Duration` (minutes) works in place of `Finish`. `Repeat` = weekly with an `Until`
    date makes one weekly session instead of a row per week. With no header row: one
    session per line as date, start, finish, venue, title, notes.
  - *Games:* columns `Date, Time, Opponent, Home or away, Venue, Round, Notes`. A
    `Score` column (3-1, ours first) marks a game as played. With no header row: one
    game per line in that order, and "@ Rovers" means away.
  - A `Type` column (Training, Game, Event, Carnival) lets one file carry both.
  - An **XPS Network import file** works as it is: Practice rows become training,
    Duration gives the finish time, "Arrive X min before" becomes a note, and the
    Coach's Notes column is never read. If the file covers several teams the sheet
    asks which to import.
  - Dates are day first (12/01/2027, 12 Jan 2027) or 2027-01-12. Times can be 17:30,
    5:30pm or 5.30 PM; a bare 1 to 6 o'clock is taken as the afternoon.
  - Importing the same file again adds nothing. A session on the same day at the same
    time with the same title, or a game on the same day against the same opponent, is
    left as it is apart from filling in a blank finish time, venue, note or round. A
    dated session that an existing weekly session already runs is not added on top.
  - Dates outside the team's season would be saved but not shown, so the sheet offers
    to extend the season to fit them.
  - **Taking an import back:** the same sheet lists **Earlier imports**, each with a
    Remove that takes out everything that import added (and the replies on it) in one
    go. Sessions and games typed in by hand, other imports, and imported games that
    have since been played are left alone.
  - Imported games are marked as entered by hand, so the Squadi sync never changes
    them. For a team whose fixtures come from Squadi, leave the league games to the
    sync (importing them as well would list them twice) and import only what Squadi
    does not carry.
- **Env teams taken over by the wizard:** editing an env-defined team in `/admin`
  stores a copy in the data store; from then on the stored copy wins for that slug.

---

## Running multiple teams (one site, one repo, one Redis)

Define every team in the `TEAMS` env var (JSON array — see `.env.example`). The code a
parent types at login selects their team, and everything is scoped to it: data, the
calendar feed (each team has its own `calendarKey`, so each team gets its own subscribe
URL), the Squadi sync (the cron/pinger syncs all teams in one call; the in-app Sync
button syncs only your team), and change emails (subject carries the team name).

Rules and notes:
- **Passwords must be unique per team** — the code IS the team selector.
- **Adding a team** = append one object to `TEAMS` and save (Render restarts with the
  new env; no code change, no deploy). Grab the new team's Squadi IDs from the FQ
  widget via DevTools, same as before.
- **Migration:** when you first set `TEAMS`, give your existing team any slug — its
  data auto-migrates from the old storage key on first read. Keep its password the
  same and parents won't notice anything.
- Isolation is enforced server-side: a team's code or calendar key can only ever reach
  that team's data.
- If `TEAMS` is not set, the original single-team env vars work exactly as before.

---

## Automatic fixture sync from Squadi

`/api/sync` polls Squadi's public fixtures endpoint for Olympic FC U8 Kangaroos White
(IDs baked in, overridable via env) and applies schedule changes to the dashboard:
date/time moves, venue & field changes, and new fixtures. **It never touches scorers,
duties, availability, focus or videos, nor the season's scores** (entered by hand), and
writes nothing if the response looks wrong. Another competition can be set to take its
scores from its draw, which only ever fills a game that has no score yet (see "Scores
from a competition's draw" below). Because the live calendar feed rebuilds from the same data, a moved game
updates in every subscribed parent calendar automatically.

Ways it runs:
- **On visit:** opening the dashboard quietly triggers a background sync, throttled
  server-side to at most once per 15 minutes — so the schedule is near-live whenever
  anyone is actually looking, without hammering Squadi.
- **Manual:** the "Sync fixtures now" button on `/league` (Set up panel).
- **Vercel Cron:** `vercel.json` schedules a daily run (7am Brisbane). Set `CRON_SECRET`
  in Vercel; their cron sends it automatically. (Hobby plan allows daily; Pro can run
  every few minutes — edit the schedule if you upgrade.)
- **Faster polling on the free plan:** point cron-job.org (free) at
  `https://YOUR-DOMAIN/api/sync?key=YOUR_CRON_SECRET` every 15–30 minutes.

**Change emails (optional):** set `NOTIFY_EMAILS` (comma-separated) and a way to send:
FootballMGR's own mailbox in Microsoft 365 (see "Email from Microsoft 365"), or a free
resend.com account's `RESEND_API_KEY`. When the sync detects changes it emails the list,
e.g. "Round 7 vs Oxley United: time Sat 13 Jun 08:00 → 09:30". The first bulk import is
deliberately not emailed.

Caveat: this is an undocumented endpoint — it may change shape without notice. The sync
fails closed (no writes, error logged) rather than guessing.

### More than one competition

A team often plays something alongside its season: a winter tournament with part of the
squad, an invitational league on other days. In the `/admin` wizard the **Fixtures**
step holds the main league, which is the season (its link, for one team or two: see
below), and a row for each other competition: its link and the name the club knows it by
(its draw is read from the link: see below). A row can be saved with just its name while
its draw is not published yet; the sync leaves it alone until its link is added with Edit.
The super admin can also type a draw's three Squadi IDs, or a Dribl fixtures request, by
hand under **Enter by hand**.

Every sync pulls each draw that has its IDs. A game from another competition is labelled
with that competition's name wherever its round shows (Results, the match screen, Home,
Duties, the calendar feed), keeps its own round numbers, and does not count toward the
season record or the stats, the same as a carnival game. If one draw cannot be fetched
the others are still applied, and the Sync button names the one that failed.

For a team defined in `TEAMS`, the same list goes on the team entry:
`"competitions":[{"id":"winterfest","name":"Winterfest","squadi":{"competitionId":"…","divisionId":"…","teamId":0}}]`.
`id` is permanent (a game is tagged with it) and `name` can change.

**How it is played.** Each competition can have its own match format, since a tournament
often differs from the season: players a side (4v4 to 11v11), keepers or not, the game
straight through or in halves, thirds or quarters, and the minutes of each. A competition
being added plans in the team's own format (Team settings) until it is given one: under
its **More options**, **Set its format** starts from the team's format, reads it back in
words ("5 a side with a keeper, 2 halves of 15 minutes: 30 minutes in all"), and the team
is saved only once it is confirmed. Its games then open in
the match day planner in that format (a game's own format, set in the planner, still comes
first), and Ask gives it with each game to come. The season always plays the team's own
format. In `TEAMS`: `"format":{"playersOnField":5,"hasGK":true,"periods":2,"gameLength":30}`
(`gameLength` is the whole game, in minutes).

**Where it is played.** A draw that names only the field ("Field 1"), as a club-run
competition's often does, gives families nothing to find: the competition's **Ground**
("Riverside Park") goes in front of it at the next sync ("Riverside Park – Field 1"), so
the game says where it is and Directions opens the ground. A game with no place at all
is put at the ground. A venue the draw names in full is left as it is. Adding the ground,
or renaming it, changes no game's place and so sends no change email; a field the draw
moves still does. In `TEAMS`: `"ground":"…"`.

**Finals rounds.** A round with no number in its draw ("Semi Finals", "Grand Final") keeps
the draw's name: the game is titled "Summer Fives · Semi Finals", and where a round number
usually goes (Results, Duties, the stats) it shows the name's letters, SF, with the whole
name beside it for a screen reader or on a long press.

Each draw has the name the club knows it by. A competition's is the name box at the top
of its row (a link read fills it in only while it is empty, and it can be typed over at
any time), and its games are labelled with it. The season can have one too, **Its name on games**
under the main league's **More options** (for example "FQ Season"): it names the season's draw on
the league page and in the Sync button's report when it could not be fetched, and left
empty the season is simply "Season". In `TEAMS` it is `"seasonName":"…"` on the team.

Every draw's row, the season's and each competition's, also takes a **website link**: the
address of the page the draw is on (its Squadi or Dribl fixtures page, a competition's
page on Majestri, or a tournament's own site). It is kept beside the IDs, has an **Open** link beside it once saved, and is
what the team's league page lists under **Draws**. It can be saved before the IDs are
known, and it must be a full `https://` address. In `TEAMS` it is `"link":"https://…"` on
the season's `squadi` entry or on the competition.

#### Setting a draw up from its link

When the website link is the team's own fixtures page on Squadi or Dribl, or a
competition's page on a club's Majestri site, the rest of the row is filled in from it,
on a phone or a computer, with no IDs to hunt for. Paste
the link into the row's link box (or type it and press **Read link**), check what is
read back under the box, and save.

- **Squadi.** Open the Squadi fixtures page, choose the competition, the division and
  your team, and copy the address (it carries `competitionUniqueKey`, `divisionId` and
  `teamId`). The site looks the competition up on Squadi, fills in the three IDs the sync
  uses, and reads back the team as Squadi names it, the division, the competition and how
  many games are published. If that is not your team, the link was for another one.
  A tournament's page that shows every division (`divisionId=All`, as Winterfest's does)
  works too: the division is kept as `All`, and the sync follows the team through every
  division of the competition, its group and its finals.
- **Dribl.** Open the competition's fixtures page on Dribl, choose your club and age
  group, and copy the address (`….dribl.com/fixtures?season=…&competition=…&league=…&club=…`).
  It goes in a competition row of its own. Your browser asks Dribl which match centre
  that address belongs to, fills in the **Dribl fixtures request** the sync fetches (see
  below), reads the draw once and says what it found: your team, the competition and how
  many games. When the draw has more than one of your club's teams it asks which is
  yours, and offers their names as Dribl spells them.
- **Majestri.** Open the competition's page on the club's Majestri site and copy the
  address (`….majestri.com.au/comp-summary?compID=…`; a team's own page,
  `team-summary?teamID=…&compID=…`, works too). It goes in a competition row of its own.
  The site reads the page and says back the competition, the division and how many games
  it has, then lists its teams in the **team on Majestri** box: choose yours and it says
  how many of the games are yours. A team's own page names your team already.

A link to any other site is kept as the website link and nothing is read from it. The
server never requests a pasted address: for Squadi it asks Squadi's own service, using
the key and IDs read from the link once they have been checked, and for Majestri it asks
the club's Majestri site for the competition's page, at an address built from the
competition's number (`/api/feed-link`, for super admins and club admins, which stores
nothing). Dribl is only ever asked by the
browser, as it is for the sync, with a plain request to its API and no cookies. Every
box a link fills in can still be typed by hand, and typing in one puts the read-back
away.

The Dribl lookup has not been tried against the real Dribl from the build environment,
which Dribl turns away. If Dribl's answer is not what the app expects, the box says so,
naming the fields it found, the link is still kept, and the super admin can paste the
request by hand as below. A club admin is told only that the link will be kept when the
team is saved, to try **Read link** again later or ask whoever runs the site, and that
the team list shows **Draw not connected** until then; the link is kept with no request,
so it does. A saved link that can't be read again keeps the draw it had, and says so. A Dribl or Majestri link pasted into the main
league's row is moved to a competition row of its own and read there.

#### A competition whose draw is on Dribl

Some competitions publish their draw on Dribl's match centre (a page such as
`premierinvitational.dribl.com/fixtures`) rather than on Squadi. A competition's row in
the wizard takes one or the other: its three Squadi IDs, or its **Dribl fixtures
request**. The quick way to get the request is to paste the fixtures page's own link
into the row (above). By hand: open the competition's fixtures page on Dribl, choose
your club and age group there, open DevTools → Network, and copy the address of the
request that starts with `https://mc-api.dribl.com/api/fixtures?`. Beside it, add **your
team's name as Dribl shows it**, which tells the app which side of each game is yours.
(Left empty, the app works it out when exactly one team is in every game of the draw,
and asks for the name when it cannot.)

Dribl's API answers any browser but turns servers away, so `/api/sync` cannot pull this
draw. A coach's browser fetches it instead and posts the games to `/api/dribl`, which
checks every one and applies them exactly as a Squadi draw is applied: the same labels,
change notices and emails, the same rule that replies and duties are never touched, and
scores taken only as the competition's set-up says (see "Scores from a competition's
draw" below). It runs:

- **On a coach's visit:** opening the dashboard as a coach, at most once per 15 minutes.
  A parent's visit does not sync it (only a coach may post a draw).
- **Manual:** the same **Sync fixtures now** button on `/league`.
- **On a schedule, once switched on:** see "A scheduled Dribl sync" below. Until then a
  Dribl draw is as fresh as the last time a coach opened the team.

Dribl publishes no description of its API. If its answer is not in the form the app
reads, nothing is changed and the Sync button says so, naming the fields it found.

**What has been checked, and what has not.** Dribl's API answers a person's browser and
nothing else: a plain request from a server (the build environment, GitHub's runners) is
refused outright by Dribl's Cloudflare ("Sorry, you have been blocked", HTTP 403), for the
match-centre lookup and the fixtures alike, and Dribl's own website and terms cannot be
read from there either. So the app's reading of Dribl's answer has been tested against
stand-ins written from what is known of it, never against a real answer, and nothing
gets past that protection: no disguised browser, no automation. The first real read
happens in a coach's browser, where the link's read-back is the check (below).

**How a Dribl draw is read.**

- *The request.* A fixtures page link is turned into the fixtures request by the
  browser: the match centre's tenant is asked of Dribl's `/api/tenants` lookup (never
  assumed), and every filter in the link (season, competition, league, club, date range,
  time zone) is kept. Only `….dribl.com` page links and `mc-api.dribl.com` requests are
  accepted; the next page is followed only by adding Dribl's cursor to the stored
  request, never by following an address in the answer.
- *Asking politely.* A page Dribl cannot answer just then (429, or a 5xx, or no answer)
  is asked for again, twice at most: after the wait Dribl asks for (`Retry-After`, where
  the browser may see it), or 1 and then 2 seconds, never more than 20. A refusal (403)
  is Dribl saying no, and is not asked again.
- *A game's state.* Read from a flag (`forfeit`, `postponed`, `cancelled`, `abandoned`) or
  the first status-like field (`status`, `match_status`, `fixture_status`,
  `result_status`, `state`), as scheduled, live, completed, postponed, cancelled,
  abandoned or forfeited.
- *Its result.* Taken only from a game Dribl calls completed or forfeited: a game not
  played yet is never a 0–0, while a 0–0 that was played is a result like any other. The
  score is read from `home_score`/`away_score` (or `home_team_score`/`away_team_score`,
  `home_goals`/`away_goals`), and a penalty shootout from `home_penalty_score`/
  `away_penalty_score` (or the like) when the score is level and the penalties differ.
  Whether a result is then filled in is the competition's **Scores from Dribl** choice
  (see "Scores from a competition's draw").
- *The check.* When Dribl calls some of the team's games finished but no score can be
  read from them, or uses a status this app does not know, or gives no status to games
  already played, the read-back says so and lists the names of the fields a game
  carried: a screenshot of it is all it takes to fix the names. Names only: never a
  team, a place or a person.

**Many syncs, many draws.** A team is synced by one sync at a time: the cron, a visit and a
coach's browser posting a Dribl draw each take the team's lock first (Redis set-if-absent
with a one-minute expiry), and one that finds it taken changes nothing and is tried again
next time. A game two of the team's Dribl competitions both ask for is applied once, with
the first. Nothing is ever deleted because a draw did not come back, or came back short.

Crests are the app's own, whichever service a draw comes from: an opponent is matched by
name to the registry in `lib/clubs.js` (files in `public/crests`), and a club with no
file there shows its initials. The logo address a draw gives is kept on the game and
never shown.

For a team defined in `TEAMS`:
`"competitions":[{"id":"premier","name":"Premier Invitational","dribl":{"url":"https://mc-api.dribl.com/api/fixtures?…","team":"Olympic FC U9"}}]`.

#### A scheduled Dribl sync (off until you switch it on)

So that a Dribl draw keeps up with nobody in the app, a GitHub workflow
(`.github/workflows/dribl-sync.yml`) can read it three times a day: 6:23 am, 12:23 pm and
6:23 pm Brisbane time. Each run asks the site for every team's Dribl draws (those with a
Dribl fixtures request saved, whether it came from a pasted link or was typed in), reads
each from Dribl, and posts the games to `/api/dribl`, where they are checked and applied
exactly as a coach's browser's are. A coach's visit still syncs as well.

It makes **plain requests and nothing more**: Node's own `fetch`, no browser, nothing that
pretends to be one. Dribl turns most servers away (GitHub's included, when this was
written), so until Dribl lets the club's requests through, a run fails and says
"refused by Dribl". That is the cue to ask Dribl to let them through. They do not need to
give an API key or admin access: one Cloudflare rule is enough, for example one that
allows GET requests to `mc-api.dribl.com` carrying a header with a value the club gives
them (the reader sends `X-Club-Sync` by default).

Set it up once:

1. **The site.** In Render, under Environment, set `CRON_SECRET` to a long random value if
   it is not set already (the scheduled Squadi sync uses the same key).
2. **GitHub.** Under the repository's Settings, Secrets and variables, Actions: add the
   secret `CRON_SECRET` with the same value, and the variable `SITE_URL` with the site's
   address (`https://…`).
3. **When Dribl agrees a header:** add the secret `DRIBL_CLUB_KEY` with the value, and the
   variable `DRIBL_CLUB_HEADER` if they chose a name other than `X-Club-Sync`.
4. **Switch it on:** add the variable `DRIBL_SYNC` with the value `on`. To try it at once,
   open Actions, then Dribl sync, then **Run workflow**: a run started by hand runs even
   while it is switched off. Switch it off after the competition by removing the variable.

Until it is switched on, the scheduled runs are skipped and nothing is asked of anyone.
With it on and no Dribl draw set up, a run asks the site and nothing else. The repository
is public, and so is what a run prints: counts, and each failure by its kind (refused by
Dribl, Dribl did not answer, the team's name needs checking), never a team's name, a
competition, an id or a link. GitHub pauses a scheduled workflow in a public repository
after 60 days without a commit; if that happens, turn it back on in the Actions tab.

#### A competition whose draw is on Majestri

A club can run a competition of its own on its Majestri site, such as a summer fives
league, with the draw on a page like `<club>.majestri.com.au/comp-summary?compID=…`.
Paste that page's link into a competition row (above) and choose your team. What is
saved is the competition's page, your team's name and Majestri's number for it; the sync
goes by the number, so a team renamed on Majestri is still found, and by the name when
the number is not on the page.

Majestri answers servers, so this draw is pulled by `/api/sync` with the Squadi ones: on
visit, by the Sync button and by the cron, and a change email names Majestri as where
the change came from. The page is read for its rounds, dates, times, fields and teams. A game whose
teams are not drawn yet (a final shown as TBA) is left out until they are, a bye is not a
game, and a semi-final or final, which has no round number, is named by the competition.
A game keeps its place when it moves to another time or field, as on Squadi. Replies and
duties are never touched, and scores are taken only as below.

Majestri's page is a web page, not a published feed, so it may change shape without
notice. If it is not in the form the app reads, nothing is changed and the Sync button
says so. The server only ever asks for the competition's page on the club's own
`….majestri.com.au` address and follows no redirect.

For a team defined in `TEAMS`:
`"competitions":[{"id":"fives","name":"Summer Fives","majestri":{"url":"https://<club>.majestri.com.au/comp-summary?compID=…","team":"…","teamId":"…"},"link":"https://<club>.majestri.com.au/comp-summary?compID=…"}]`.

#### Scores from a competition's draw

The season's scores are entered by hand: MiniRoos keeps no results at U8, and Squadi
shows every one of those games as 0–0. Any other competition can take its scores from its
draw instead. In the wizard, a competition whose draw is on Squadi, Dribl or Majestri has a
**Scores from …** switch under its **More options**: on for a competition being added, off for one
saved before the switch existed, and changed with Edit at any time. With it on:

- A game's score comes in once its result is final: on Squadi, once the competition has
  confirmed it (Squadi locks a confirmed result, and never locks the 0–0s of a draw that
  keeps no results); on Dribl and Majestri, once the result is shown there.
- It fills a game that has no score yet, on or after the game's date, and marks it as
  taken from that site. It never changes a score already in the app, typed in or taken
  before, and a score a coach clears stays cleared. A cancelled game takes none.
- It is quiet: no change notice and no email, since a result is not a schedule change.

A draw's link read-back says how many of your games came with their scores. Dribl's
answer could not be seen from where this was written, so its reader looks for the usual
names and says, with the fields it found, when a finished Dribl competition gives none
it can read (see "A competition whose draw is on Dribl").

The season record and the stats count the season's games only, as before: a
competition's results show on its own games and in Results. In `TEAMS`, the choice is
`"scores":true` on the competition.

#### A squad for a competition

A competition often takes part of the team. In **Team settings → Competition squads**
the coach turns **Everyone** off for a competition and switches off the players who are
not going. From then on its games are for that squad:

- only those players are counted on Home, the match screen and Who's in, listed for
  duties and put in the game manager's roster;
- only their families are asked to reply. A family whose child is not going is told so on
  that game ("Alex isn't in the Winterfest squad.") and their Home card moves on to the
  next game their child is part of;
- everyone still sees the game in Results and on the calendar.

The season is always everyone. A squad is kept per competition on the team document
(`competitionSquads`) and saved through its own route, `/api/competition-squad` (coach
only), so no other save can undo it. If every player in a squad has since left the team,
the competition goes back to everyone. A team with no players yet has nobody to pick, and
the card says to add them under Squad first. A save that fails is said under its own
competition, and the switch goes back to what is stored.

While the card is on screen, a squad never goes back to something other than what was
tapped without the reason being said, under the row that was tapped:

- the last player switched off: a squad needs at least one player, so everyone is in
  again (said at the tap);
- a player who has left the team since the page was opened: left out, by name;
- a pick whose players the server knows none of (the players were cleared and added
  again since the page was opened; importing a list again keeps everyone's id, so that
  alone does not do it): refused, and what was stored is kept, where it used to be
  quietly stored as everyone.

The last two mean the page is out of date, so the card offers **Reload**, which opens the
hub afresh on Home. A page opened before a player was *added* cannot tell: a squad picked
on it leaves the new player out until it is reloaded.

### One squad that plays as two teams

Some squads enter the season as two teams and play two games each round. In the
**Fixtures** step, under the main league's **More options**, **Add a second team** gives
the season a second row; each row then needs a short label (at most 12 characters, and different from the
other), which names that side on every one of its games.

Each sync applies both feeds onto the same squad. A round with a game on each side is a
paired round: both games show with their side's label, one reply covers both, and the
calendar feed has one event per game with the side in the team's name. If one feed
cannot be fetched the other is still applied, and the Sync button names the side that
failed. A team with one feed has no sides, and nothing changes for it. Other
competitions keep a single feed each.

#### Before the draw is out, and games entered by hand

The two rows can be saved with a label each and no link: the squad then plays as two
teams by name alone (`sides` on the team's entry, `team.sides` on its document), and the
links are added when the draws come out. Renaming a team renames it on everything that
carries it.

A game entered by hand (**Add fixture**) has a **Team** choice: whole squad, or one of
the two. A team's game pairs with the other team's game on the same day in the same
competition, whatever their round numbers, so two friendlies at different times and
fields are one paired round with one reply. Choosing a team for a game that has no
partner that day offers to **add the other team's game too**: same opponent, day and
place to start from, and the replies already given. That is also how an existing
whole-squad game is split in two. Games from a draw keep their draw's team.

#### Picking who plays in which team

The whole squad replies once, and the coaches then pick each game's team. On either
game's screen the **Teams** card lists both and opens one sheet for the round: the first
team's column on the left, the players down the middle with their replies, the second
team's on the right. A tap puts a player in that team, and for a coach who picks both it
takes them out of the other unless **A player can be in both teams** is on. Each column
opens on what is stored or, before anything is, on the players whose **usual team** it
is (optional, on the player's sheet) who have not replied Out. Until a game has a team
it is for the whole squad.

- **Game day** (the planner, its roster, minutes and lineup) is the picked team.
- **Show families** on the sheet lets each family see their child's team, kick-off and
  field on the game. Until then families see nothing of the pick. Replies, the calendar
  feed and duties are unchanged: every family still sees and replies for both games.
- **Each coach their own team.** In Team settings → Team staff, a coach can be given a
  **game day team**. They then pick and plan only that team's games, and see the other's
  read-only. A coach with none (Both), a coach signed in from the extra coach emails and
  Club admin can do either. It goes by the email the coach signs in with.

A game's team is `fixture.sidePlayers` (player ids) with `fixture.sidePublished`, written
only through `/api/side-team`; `lib/protect.js` keeps the whole-document save from
writing them, `lib/visibility.js` keeps an unshown team from families, and `/api/plan`
refuses the other team's coach.

For a team defined in `TEAMS`, `squadi` is then an array of the two labelled feeds:
`"squadi":[{"label":"Reds","competitionId":"…","divisionId":"…","teamId":0},{"label":"Blues","competitionId":"…","divisionId":"…","teamId":0}]`.

## Opposition crests, and where the game is

Wherever a game is written "vs Somebody" the opposition's crest is beside it: the Next
game card, every game row (Home's next 7 days, the calendar list and a day's sheet,
where it stands in place of the trophy icon), Results, the duties list, the header of
a game's own screens (match detail, and Who's in for the game), the match day planner,
and **My teams** for a family on two or more teams.

Wherever someone is asked to answer, the sheet says what for and where. The **reply
sheet** (in a team and on My teams), the sheet for taking a **duty**, and the reply card
on a player's own screen all show the opposition and its crest, the date and time, home
or away, the ground, and a **Directions** button that opens the ground in Google Maps.
A game with no ground yet says "Venue to be confirmed". A reply on a paired round
covers both games, so its sheet gives each side's kick-off and field, with the ground
named once when the two share it. Training says where it is too.

The built-in crests come first, unless the admin has chosen a logo for the club from its
own website (below). They are the site's own files, found by the opponent's name: the set is in `public/crests` (512 px PNGs, padded so a round crop clips nothing)
and `lib/clubs.js` maps a team name to its file by the words in it ("Oxley United U9
Eagles" is Oxley United). To add one, put its PNG in `public/crests` and add a line for
it to `lib/clubs.js`. A club with neither a built-in crest nor a logo found for it (below)
shows a disc with its initials.

### Logos found on Squadi and Dribl (the club logo library)

Tournaments bring opposition the built-in set doesn't cover: interstate clubs,
independent academies, tournament-only teams. For those, the site uses the logo Squadi or
Dribl gives the team, kept in a club logo library (`lib/clubLogos.js`, one document for
the whole club, stored beside the teams). It is an extension of the built-in set, not a
second one:

- **A built-in crest wins over anything found.** A team the set knows keeps its crest
  whatever a draw says, and the library never changes the set. Only a logo the admin
  chose for the club (below) comes before it, since a club can change its crest.
- **Where the logos come from.** Squadi gives each team a logo on every game. For a
  league team it is the club's: Squadi files it under the club's organisation number,
  and every team of that club carries the same one. For some tournaments (Winterfest
  among them), every team carries the competition's own logo instead. That is no one's
  crest and is never used, so those teams keep their initials unless the club is in the
  built-in set. Dribl gives each side's logo on its games (`home_logo`/`away_logo`, or
  similar), and the match centre's club list (`/api/list/clubs`) gives each club's. Both
  are read in a coach's browser, as Dribl's games are. Squadi's team and club lists need a
  Squadi login, so they are not used.
- **Club, team or neither.** A club's logo is shown for all its teams. A team's own logo
  (an academy's badge, say) is shown for that team only and comes before its club's.
- **The same club, by evidence only.** Two teams are the same club when the provider says
  so: the same Squadi organisation number, the same Dribl club id, or the very same logo
  image. Never because their names look alike, and never across providers. A team first
  seen without an id is matched later only by its exact name on the same provider. One
  club with many team names stays one club.
- **References, not copies.** The library keeps where the provider shows a logo, never a
  copy of the image. Squadi's licence doesn't let its users copy a copyrighted image
  through it without the owner's permission, and Dribl's terms couldn't be read. So the
  image loads from Squadi's or Dribl's own site, asked for without saying which page it is
  on. Only Squadi's own storage and Dribl's own sites (`*.dribl.com`) are used. Another
  host, for a provider that keeps its logos elsewhere, can be allowed exactly with
  `LOGO_HOSTS` (host names separated by commas, no wildcards): the Dribl read-back names
  any such host.
- **Found as the games come in.** Every sync tells the library what its draws showed,
  after the games are saved and under its own lock. That step can't fail a sync, hold up
  a score or change what the sync reports. What the library knows is worked out afresh on
  every read, so a logo found today shows on every past and future game against that
  team, on every team page. The logo is never saved into a team's games.
- **Club admin → Logos** (super admin) lists every opposition team with what is shown for
  it: the counts, the teams still without a logo, the logos you chose, the logos found and
  where from, and the built-in crests, one row per club. **Find missing logos** reads every team's Squadi draws again on the
  server, and every Dribl draw with its club list in the admin's own browser. No game is
  changed. **Hide** keeps a found logo from being shown. It hides a club's logo for all
  its teams, or a team's own logo for that team. **Show** undoes it. A choice made here
  is never changed by what a draw says later.
- **Any club's logo from its own website.** Every club can be linked to its website and
  given a logo picked from it: **Add club logo** for a team still without one (or with
  one hidden), **Change logo** for a logo found or a built-in crest, and **Change** for a
  club already chosen, when its logo changes. The club's name is guessed from the team's
  ("Valley Wanderers FC NPL U11 Gold" is "Valley Wanderers FC"), or for a built-in crest
  from the words its teams all start with, and can be changed. Before anything is saved,
  the admin sees every opposition team the name covers. Then paste the club's website:
  the server reads that one page and offers what looks like its logo: what the page
  itself calls its logo, images named or captioned logo, crest or badge, the icon the site
  gives phones, and the picture it shares. The logo in use stays on offer beside them.
  Pick one and save. A link straight to a logo image is offered as it is, without the
  server asking the site for it.
- **Held for the club.** A chosen logo shows for every team whose name has every word of
  the club's name (letter case and punctuation aside), its future teams too, as the
  built-in crests are matched. Every word counts, "FC" included, so "Seaside FC" is not
  "Seaside Rovers". A name made only of words every club has ("FC", "Football Club") is
  refused. A chosen logo comes before the built-in crest, anything found on Squadi or
  Dribl, and a hide, since it is the admin's own choice. Where two chosen clubs both fit a
  team, the one with more of its words is shown, and the read-back counts it that way.
  Renaming a club while changing it replaces the old one. **Remove** takes it out again,
  and its teams go back to the built-in crest or what the draws show.
- **Filling the circle.** A logo that isn't a built-in crest is fitted inside its circle on
  white with only a thin margin. One with space of its own around it can be enlarged, up
  to 160% in steps of 5%, with **Size in the circle**, seen at full and list size as it
  changes. The size rides on the logo's link (`#fill=1.3`), which a browser never sends
  with the request for the image, and the enlarged logo is cut back to its circle so it
  never spills past its place. A logo found on Squadi or Dribl can be enlarged too:
  **Change logo** offers it as the logo in use, and saving makes it the club's choice.
- **Reading a club's site, carefully.** Only a public https site is read. Its name is
  looked up first and refused if it points into a private network, every redirect is
  checked the same way, and there is a time and size limit. The request says what it is
  (`club-logo-finder`). A site that puts up a page checking its visitor is a person
  ("One moment, please…") is never got round: the admin is told, and can try again or
  paste the logo's own link. As with Squadi's logos, the link is kept, not a copy, and
  families' phones load the logo from the club's site without saying which page it's on.
- **The Dribl read-back** (pasting a Dribl link in the team form) says how many of the
  teams we play come with a logo the site can show, the host any others are on, the field
  names a game had when Dribl gives no logos, and what Dribl's club list holds. A
  screenshot of it settles what Dribl actually sends.

### The team's own logo

A team shows its club's crest until it has a logo of its own (`ourCrest` in
`lib/clubs.js`):

- its own logo, when it has one;
- else the crest of the club chosen in team setup, when the app has artwork for it
  (`public/crests`);
- else, for a team whose club has no artwork here, its initials;
- a team with no club set (one set up before clubs were asked for) shows Olympic FC's
  crest, as every team did when the app was that club's.

The coach sets a logo in **Team settings → Club logo**, and an admin in Club admin → the
team → **Edit** → **Extras**. That part of Extras is left out while the team's club has a
crest here and the team has no logo of its own: there is nothing to choose.

- **Upload a picture**, or **find it on the club's website**: paste the website, tap
  **Find logos**, and pick the club's logo from what the page offers, read the same careful
  way as an opposition club's site (above). The site is read by the server, which also
  fetches the picture picked: only a picture (PNG, JPEG, GIF, WebP, AVIF, ICO or SVG, told
  by its first bytes rather than by what the site calls it) of at most 2 MB is taken.
- **Fitted for the circle.** The browser cuts away any see-through margin round the picture
  and keeps it as a square 256 px PNG, so the logo starts out as big as it fits.
  **Size in the circle** enlarges it further, up to 160%, seen as it will look beside the
  team's name on a game, ring and all. The header shows the logo whole.
- **Kept with the team.** Unlike an opposition club's logo, the team's own is a copy: it
  shows on every page, so it never depends on the club's site staying as it is, and
  families' phones never ask the club's site for it. **Save logo** saves the logo, its size
  and the website it came from (for finding it again) on their own, through
  `/api/team-settings`; **Undo changes** goes back to what is saved, and **Remove** goes
  back to the club's crest (or the initials, as above).
- **Who can.** Reading a website needs someone signed in: the team's coaches, club admins
  and the super admin (`/api/logo-site`), not while viewing as someone else, and each
  sign-in gets 30 reads in ten minutes.

Messages that leave the site (the WhatsApp reminder, a shared game, the calendar feed)
and the Ask tab's answers are plain text, so they name the opposition without a crest.

### The kit to wear

A team has two kits, home and away, each in a colour chosen from fifteen (`KIT_COLOURS`
in `lib/clubDirectory.js`): red and blue until others are chosen. Each team wears one of
them as a rule. Both are set in **team setup**: Club admin → the team → **Extras** →
**Playing kit**, or the coach's Team settings → **Playing kit**, where a colour saves as
it is tapped. A new team starts in the home kit. For a colour clash the coach switches
one game to the other kit on its **Edit** sheet, and choosing the team's kit there again
puts the game back on it.

Choosing a club in team setup fills in its home and away colours when it is in the
lookup built into the app, read off the jersey pictures in
[Football Queensland's kit register for the FQ Academy, 2026](https://footballqueensland.com.au/wp-content/uploads/2026/02/FQ-Kit-Register-2026-FQ-Academy.pdf).
They are a starting point: the form says where they came from, and either can be
changed. A colour picked by hand is never replaced.

A coming game's kit shows on the Next game card, on the game's own screen ("Sky blue
kit", beside when to arrive), in its WhatsApp message, on the match day pitch (the
shirts are that colour), and in Ask. A team with no kit set shows none, unless the
coach gave a game its own.

What is stored: `team.club` (the club's key in the directory, or its name as typed),
`team.kit` (`{ home, away }`, colour keys) and `team.strip`, which is still `"Red"` for
the home kit and `"Blue"` for the away kit whatever colour they are now, as is a game's
own `strip`: those were the two kits' colours when the app was one club's, and every
game already saved holds them.

---

## Session plans on a training

A session plan on the coach's phone at training: the club's weekly plan, or one of the
coach's own. It is off until **Session plans** is switched on for a team: Club admin →
the team → **Edit** → **Extras** → **Duties and features**. Only coaches see any of it.
A parent's browser is never sent a plan, a page of one, which plan is on a training or
the focus chosen for a week (`lib/visibility.js` takes `plans` off every training and
`planFocus` off the team for anyone who is not a coach, and every route below answers
403 to them).

**Whose plans they are.** The library is one for the whole site and holds two kinds:

- **The club's plans** are looked after by a club admin or super admin, in **Club admin
  → Session plans** (a club admin sees it under their teams): **Add a club plan** takes
  the plan as the club sent it (a PDF), and reads the plan from it for the admin to
  check ("Adding a club plan from its PDF", below); **Hide** takes a plan
  away from coaches without deleting it, and **Show** brings it back; **Delete** asks
  first. A coach uses the club's plans and cannot add, change, hide or delete one. A
  club admin who also coaches gets **Add a club plan** on a training too.
- **Coaches' own** are added by a coach and shared with every team's coaches. A coach
  deletes only what they added; a club admin can delete any.

**What a coach does.** On a training, the **Session plan** card sits above "Who's
training?" and opens the library for that training:

1. **Focus for the week.** The focuses are those of the club's plans (each plan's
   skill, such as "Passing & receiving"). The one for the club's plan that week is
   chosen to begin with; the coach can pick another, and it is kept for that week.
2. **The club's sessions** for that focus, the one for this week first. On a training
   in a club plan's week the card offers the session that falls to it when the week's
   trainings are put in date order (the first training gets Session 1, and so on), and
   one tap puts it on. Nothing goes on a training by itself. A week with more trainings
   than the plan has sessions is offered nothing, and neither is a week where the coach
   chose another focus: the coach picks in the library.
3. **Coaches' own** for that focus, from any team.
4. **Make my own.** A few questions (the focus, how many players, how long, the space,
   the kit, the group, anything else) and the assistant drafts a session: three or four
   blocks with an area, how it works, coaching points, a question, easier and harder.
   The coach reads it, changes any line, and **Save and use** keeps it and puts it on
   the training. It has no diagrams, and it is marked as drafted with the assistant and
   not the club's plan wherever it is shown. It can be changed again afterwards: **Edit**
   on the plan screen, or **Edit this session** in the library, opens the same form. Only
   the coach who added it (or a club admin) can, and the changes show for every coach
   who uses it, on every training it is on.
5. **Add a PDF for reference.** A session the coach already has as a PDF, kept as its
   pages with a title and a focus. Nothing is read out of it: on the training it is
   shown as the pages themselves.

Once a plan is on, the card opens it: the session's blocks and minutes, then each block
with a **Set up** tab (the plan's own diagram, the area and players, how it works) and a
**Coach** tab (a countdown for the block, the coaching points, the question to ask,
easier and harder). A club plan's diagram is a crop of the page as it was sent, and a
tap shows the whole page. Where a plan gives sizes by age ("U9–U10: 25 × 20m"), the
team's age group picks the one shown.

**The club's own words.** Nothing in a club plan is rewritten, summarised or generated:
every line on the screen is a line from the plan's data, and every diagram is the
club's own page. Where the data was copied from the PDF by the assistant (next), every
line was checked against the PDF's own words before the plan was added.

**Adding a club plan from its PDF.** A club admin chooses the PDF. For the five plans
of Cycle 1 the site already has the data (it knows them by the PDF's name) and nothing
more is needed. For any other PDF, **Read the plan from this PDF** sends the PDF and
the words on each page to the assistant, which copies the plan into the site's format
(`/api/session-plan/convert`; it can take a minute or two). Nothing is saved yet. The
copy comes back as a form:

- Every line of the plan is a box that can be changed. The site looks for each line on
  the page of the PDF it came from, comparing letters and digits only (capitals,
  spacing and punctuation don't count, and "&" is read as "and"). A line that is not
  there as written is tinted amber, with "Not on page 2 as written. Check it." This is
  what stops a reworded sentence or a changed size getting through: the admin reads
  the PDF and puts the line right, and the amber goes when it matches
  (`asWritten` in `lib/sessionPlanCheck.js`).
- **Week beginning** is worked out from the week the plan prints ("11 Jan" becomes the
  nearest 11 January that is a Monday, within six months) and can be changed.
- Each diagram's crop is shown. The assistant's box is rough, so the browser moves each
  edge onto the diagram panel's edge (`snapBox`); **Use the whole page instead** shows
  the page uncropped.

**Add plan** then saves it the same way as a plan with a data file. With lines still
amber it says how many and asks for a second tap, for a line the check has wrong. The check proves
each line is the PDF's; it cannot prove nothing was left out, or that a line sits under
the right heading, so the admin should look through the form against the PDF. A PDF
over 3.5 MB, or a scan with no words in it, can't be read this way. The site reads at
most 10 plans a day. **Have a plan data file?** under the PDF still takes a data file
made outside the site.

**Session plans by email.** With the site sending through Microsoft 365 ("Email from
Microsoft 365") and `PLANS_INBOX_ADDRESS` set (the mailbox the site sends from, like
`hello@footballmgr.au`, or a shared mailbox of its own), a plan's PDF can be emailed to that address instead of being
chosen at Club admin. The site reads it as **Read the plan from this PDF** does, and it
waits under **Received by email** in Club admin → Session plans.

- **Nothing that arrives is in the library until a club admin adds it.** They open the
  item, answer what the site couldn't settle by itself, look it over and tap **Add to
  the library**. The questions: the plan's week, when it wasn't found, isn't a Monday
  or is over six months away; lines that are not on their page of the PDF as written
  (corrected there, or marked right as written); and a plan of the same title and week
  already in the library (replace it in its place, or dismiss this one). A plan with
  nothing to settle says "Nothing to answer. Look it over and add it."
- **Who may send.** A super admin or club admin, or a coach of a team with Session
  plans on, from the address they sign in with, and only when the mail server vouches
  for that address (a DMARC pass, or SPF and DKIM passes for its domain; mail from
  inside the same Microsoft 365 organisation counts). A coach's plan waits for a club
  admin like any other. Nothing of anyone else's is kept.
- **The reply.** The sender is told what arrived: the plan's title, week, sessions and
  blocks, and for a club admin the link to review it; or what couldn't be read.
- **The email's words are never read.** Its PDFs are the plans (up to 5 an email,
  3.5 MB and 20 pages each). The message itself is not read, kept, shown or
  sent to the assistant.
- **In the mailbox the site sends from** (`PLANS_INBOX_ADDRESS` the same as
  `M365_MAILBOX`), the only mail touched is an unread email with a PDF from someone
  who may send plans: it is read, marked read and moved to the mailbox's "Session
  plans" folder, once. Every other email is left as it was, unread and unmoved, and
  nobody else is answered. **Check for new email** says how many PDFs it left alone
  and why. The site can read that mailbox's other mail (Exchange has no narrower
  permission), though it doesn't.
- **In a mailbox of its own** (any other address), all its mail is plans mail, a
  stranger gets the one reply a day, and the site can't read the mailbox it sends
  from. The plans address is never an alias: Exchange shows mail sent to an alias
  from inside the organisation as sent to the main address.
- **What is kept.** The PDF, until its plan is added (its pages are then pictures, as
  for any plan) or dismissed, and for 30 days at most. A dismissed item keeps nothing.
- **Setting it up.** Run `scripts/m365/setup-mail.ps1` again with `-PlansAddress`
  added, in PowerShell 7 on a computer or in Azure Cloud Shell. With the same address
  as `-Mailbox` it lets the app read that mailbox as well as send from it; with
  another address it makes that a shared mailbox of its own and lets the app read
  that one only (Exchange's "Application Mail.ReadWrite" role over a one-mailbox
  scope either way; without the switch the script goes on refusing anything but
  sending). Set `PLANS_INBOX_ADDRESS` on the host, then
  tap **Check for new email** once at Club admin → Session plans: that also asks
  Microsoft to tell the site when mail arrives (a subscription, which lasts under a week and is renewed by the
  scheduled sync, `/api/sync` with `CRON_SECRET`; it needs `AUTH_URL` to be the site's
  https address). If a notification is missed, the scheduled sync or the button finds
  the mail.
  Exchange can take up to two hours to apply the new permission.
- A site sending through Resend has no mailbox to read, so no plans by email.

**What the assistant is sent.** For **Make my own**, when the coach taps **Draft my
session**: the coach's answers and the team's age group (`buildDraftPrompt` in
`lib/sessionPlan.js`). For **Read the plan from this PDF**, when a club admin taps it:
the club's plan (the PDF and its words) and nothing about any team. A plan that
arrives by email is sent the same way when it arrives, never with the email's words. Both go to
Anthropic's Claude with the site's `ANTHROPIC_API_KEY` (model `ANTHROPIC_PLAN_MODEL`,
by default the one Suggest uses). No player's name or details are sent by either.
Without the key the buttons say the assistant isn't configured; everything else works.

**The clock** counts down on that phone only. It is not saved or shared, and it starts
again from the block's minutes when the coach leaves the block. While it runs the
screen is kept awake where the browser can do that (Screen Wake Lock: Chrome, Edge, and
Safari from 16.4); elsewhere the phone's own auto-lock still applies.

**The data file** for a club plan is JSON in the format `footballmgr-session-plan`,
version 1: the plan's title, week (`weekOf`, a Monday), ages, kit and focus, then its
sessions and each session's blocks (name, minutes, set-up facts, rules, coaching points,
and `page` and `box`, which say where on which page the block's diagram is). The five
plans of Cycle 1 are in `lib/sessionPlans/`, and the site finds one of them by its PDF's
name ("Cycle 1 Week 3 ….pdf"), so adding those takes only the PDF; any other plan is
read from its PDF (above) or added with a data file. `scripts/session-plan-reader/` is
a reader that makes a data file from one of the club's PDFs outside the site, without
retyping a word and without the assistant, and checks every string against the page;
its README says how to run it. The site keeps only the keys it knows (`sanitizePlan`), and refuses a data file
that names a page the PDF does not have. A coach's own is kept in the same format: a
drafted session with no pages, a reference PDF with `reference: true` and no blocks.

**Where it is kept.** In Redis: `club:plans` (the list: each row says whose the plan is,
who added it, and whether it is hidden), `club:plan:{id}` (one plan's data) and
`club:plan:{id}:page:{n}` (one page as a JPEG, 1600 pixels wide, under 350 KB); on a
computer with no Redis, the same under `.data/`. A PDF itself is not kept: the browser
turns each page into a picture and sends the pictures one at a time. A five-page plan
takes up to about 2.3 MB, so a 40-week season of club plans is 60 to 95 MB: inside
Upstash's free 256 MB, but by far the largest thing the site stores, and coaches'
reference PDFs add to it (20 pages at most each), so delete what is no longer used. The
library holds at most 200 plans. On the team's own document: which plan is on which
training, on the training (`plans: { "2027-01-12": { plan, session } }`), and the focus
chosen for a week (`planFocus: { "2027-01-11": "Dribbling" }`, by the week's Monday).

**Honest limits.** A plan is offered only on trainings inside the team's season, so a
plan for next January is offered once the team's season covers January. A plan's pages
need a connection when the plan is opened; after that the session runs without one,
until the page is reloaded. Hiding or deleting a plan takes it off every training it
was on: the card there goes back to "No plan yet". A drafted session is a draft: the
assistant can get an area or a number wrong, which is why the coach is shown it to
change before it is kept and can edit it afterwards. An edit is not drafted again by
the assistant: to start over from new answers, make another.

The routes, each its own narrow write: `/api/session-plan` (the list, one plan, put on
or take off one training, the week's focus, hide and show, delete),
`/api/session-plan/add` (a new plan's data, or a coach's drafted session saved over), `/api/session-plan/page` (one page, in or
out), `/api/session-plan/draft` (a session drafted from a coach's answers; it saves
nothing) and `/api/session-plan/convert` (a club plan copied from its PDF, for a club
admin; it saves nothing).

## The Unity Cup on a training

The club's in-house small-sided games, run from the coach's phone at training: teams
that change every round, a result per game, and each player earning their own points
(win 3, draw 1, loss 0). It is off until **Unity Cup** is switched on for a team:
Club admin → the team → **Edit** → **Extras** → **Duties and features**.

**Who sees it.** Coaches, to begin with: a parent's or player's browser is not sent the
games, the results or the leaderboard (`lib/visibility.js` takes `unity` off the
document for anyone who is not a coach). A coach can let them look: **Team settings** →
**Parents can see** → **At training** → **The Unity Cup's games and leaderboard**
(`team.parentsSee.unityTrophy`, off by default, offered only while the team uses the
trophy; a club admin has the same switch under *What parents see*). With it on, a
training shows parents and players the Unity Cup card once any games have been made,
and it opens the same three tabs to look at only: the teams and each game's result in
words, the leaderboards, the rules. Nothing there can be changed, set pairings are not
sent, and `/api/unity` still answers 403 to anyone who is not a coach. Switching it off
takes it away again at their next load.

**From a session plan.** On a team that also uses Session plans, a plan's **Game day**
session has a **Unity Cup** button under **Start session**: it opens the cup for that
training, and Back returns to the plan.

**What a coach does.** On a training, the **Unity Cup** card sits under the session
plan and opens the cup for that training, full screen, with three tabs:

1. **Games.** *Who's here* starts with everyone ticked except those who replied that
   they are out. Choose the games at once (one pitch each), the rounds and each game's
   two bib colours (blue, green, white, orange, yellow, red), then **Make the teams**.
   Each round shows every game's two sides by bib colour and first name, with
   *[colour] win / Draw / [colour] win* under it; a second tap on a result takes it
   off. With exactly 12, 16 or 24 players the club deck's own fixture table can be
   used instead (**Deck table**), with numbers handed out at random.
2. **Leaderboard.** **One session** (points per round) or **Running total** (a column
   for each session that has a result; a blank is a session the player missed). Level
   on points share a place: the deck names no tie-breaker. **Copy the results** gives
   text for a message.
3. **Rules.** The deck's purpose, format, restarts, scoring and coach notes.

Mid-session, under **Changes**: **Change who's playing** (a late arrival or someone
leaving: rounds with a result stay, and those from the round chosen under *New teams
from* are drawn again for the new group; if a round is being played, start from the one
after it), **Reshuffle round N** (always different teams), **Add a round** (up to 8),
**Remove round N** (the last round, while it has no result, for a session that stops
early) and **Delete this session** (two taps; it takes the day's results with it).
Tapping a bib changes its colour for the whole session; picking the other side's
colour swaps the two.

**How the teams are picked** (`makeRounds` in `lib/unity.js`). Round by round it takes
the teams that repeat the fewest team-mates, then the fewest opponents, keeps players
moving between pitches, and shares out the extra-player side of an uneven game (nobody
sits out: 19 players is 4v3, 3v3 and 3v3). Rounds played on earlier days count, so a
new session favours players who have not been team-mates yet; rounds drawn but never
played do not. The draw is made in the browser; the server checks what it is sent
(only this team's players, nobody twice in a round, no round with a result changed).

**Names.** First names, with the first letter of the last name where two players share
one ("Leo G", "Leo K").

**Results from the page this came from.** The cup began as a page outside the site.
**Bring in results from the old Unity Cup page**, under *Other sessions*, takes that
page's data as a file (`footballmgr-unity-trophy`: its players' names and its
sessions), matches each name to one of the team's players for the coach to check, and
adds the sessions with their own dates and results. A session already here is left
alone, so bringing the same file in twice adds nothing. A name matched to nobody comes
out of the games it was in.

**Where it is kept.** On the team's own document, as `unity: { days: [...] }`: one day
for each training's games, with its date, the training it was made on, who was there,
the rounds, the results and the bibs. A day is not on the training itself, so deleting
a training leaves its results on the leaderboard. `/api/unity` is its only writer, one
narrow write per action (make, result, redraw, bibs, delete, import), each made over
the document as stored, so two coaches entering results at once both land; the
whole-document save never writes it (`lib/protect.js`). At most 120 days are kept.

**Honest limits.** A training has one set of games. A player can't be moved from one
team to another by hand: draw the round again. A set pairing (one player kept with
some team-mates and away from others) that a brought-in session carries is shown and
kept when that session's rounds are drawn again, but one can't be made in the site.

## Saving on a slow connection

Some screens save on every tap. Each sends one save at a time for each thing saved, so
an answer to an older save never puts back a newer tap:

- **Parents can see, a player's ratings and coach note, and the game plan** use
  `lib/saveQueue.js`. A change made while a save is out shows at once, waits, and goes
  next with the newest of everything. If a save fails while a newer one waits, what it
  carried (a note behind a rating, a keeper change behind a plan) goes with the newer
  one. A save with no answer after 15 seconds counts as failed. Only the last answer is
  shown: a failure puts back what the server last kept and says so (for the game plan,
  see below). A coach note that was not kept stays in the box, even if the player's
  screen is left and opened again, and goes with the next rating, when the box is
  tapped in and out of again, or when the player's screen is left.
- **Match format** has its own queue that works the same way, except that it waits half
  a second before sending and has no 15-second limit.
- **Competition squads** also sends one save at a time; a failure puts back what is
  stored, drops any tick waiting behind it, and says so on the competition.

The planner says **Saved** only once the server has kept the plan. If it has not, the
header says "Not saved yet. Trying again…" and the plan is sent again after a short
wait (5 seconds, then longer), with the next edit, or when the planner is closed,
whichever comes first. A save the server refuses (signed out, no longer allowed, the
game removed) is not sent again: the header says why. While viewing as someone else
the header says "Read only: not saved". A planner only opened, with nothing changed,
never sends its plan again and says nothing if that save fails, so a phone that only
looks cannot later overwrite the one running the game. While that game's planner is
open, the page leaves the plan alone unless the server refused it; if the save made on
closing fails too, the page says so and only that game's plan goes back to the last one
kept. If another game's planner is open by then, the message waits until it is closed.

The team form in Club admin keeps nothing until Save changes or Create team is tapped
(Rotate calendar key, in the form, acts at once). While that save is out the form is
locked, Cancel included (what has been sent can't be taken back), and no other team can
be opened, edited or removed. After 20 seconds it says it is still waiting for the
server. Save waits for a new logo that is still being fitted or fetched from the club's
site, and says so. A failed save is said just above the form's buttons, with the form
left as it was typed; other failures, such as removing a team, are said at the top by
the team rows. With changes in the form, or a new logo on its way, Edit on a team
(another, or the same one, which starts the form again) and Open ask before throwing
them away; the team's own logo loading after the form opens, and reading a saved link
again, are not changes. Cancel asks first too. The other ways off the page throw them
away without asking, for now: the back arrow, the League page, View as, Sign out, the
phone's back gesture and reloading.

## Honest limits (unchanged by going to a website)

- **Squadi** still has no public API — keep transcribing scores. Server-side scraping of
  their private endpoints is brittle and against their terms; not built in.
- **Veo** still can't be embedded anywhere (their setting). Veo links open in a new tab;
  YouTube links embed.

## Children's data

This site holds kids' names, locations, schedules and video links. Each person signs in
with their own email and sees what their role allows (see "Account login and roles"
above); taking their email off the team takes their access away. The calendar key is the
one shared secret: anyone with a team's calendar link can see its schedule. Keep it to
the team, don't index the site publicly, and align with your club's consent policy.

A child can be given a login of their own (see "Player logins"). It is
off unless a coach types the child's own email onto their record, it shows the child
nothing a parent would not see, and clearing the field removes it. Decide with the
family before adding one.

The Unity Cup (see "The Unity Cup on a training") keeps each child's points from
the club's in-house games. Only coaches are sent them, unless the team's coach switches
on *The Unity Cup's games and leaderboard* under *Parents can see*: then the team's
parents and players see every player's first name and points.

A session plan (see "Session plans on a training") holds no child's details: it is
coaching material. Nothing about a child is stored with a plan. When a coach asks the
assistant to draft a session, their answers and the team's age group are sent to
Anthropic, and nothing about a child is: the form asks for numbers, not names, and
tells the coach not to name players in the free-text box. When a club admin has the
site read a club plan from its PDF, the PDF is sent to Anthropic: a plan that names
children should not be added this way.
