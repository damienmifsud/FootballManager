#!/usr/bin/env bash
# Sets up the development site on Azure App Service, once (README, "The
# development site on Azure"). The real site stays on Render.
#
# Run it in Azure Cloud Shell (https://shell.azure.com, Bash), signed in as the
# Microsoft 365 admin who made the Azure subscription:
#
#   git clone -b dev https://github.com/damienmifsud/FootballManager.git
#   bash FootballManager/scripts/azure/setup-dev.sh --subscription "FootballMGR Dev"
#
# (--subscription is the subscription's name or ID: `az account list -o table`.)
#
# It makes, in Australia East:
#   1. A resource group, a Basic (B1) Linux App Service plan and a Node 24 web
#      app, HTTPS only, TLS 1.2 or later, no FTP, no publishing passwords,
#      always on (it costs the same on B1 and spares the first visitor a wait).
#   2. The web app's settings. It asks for the ones to copy from the Render
#      development service (the development database, sign-in, Ask), with the
#      secret ones typed unseen and never put on a command line.
#   3. The identity GitHub Actions deploys as: a managed identity that trusts
#      a job on this repository's `dev` branch, and may deploy to this one web
#      app and nothing else. No password is stored anywhere.
#   4. Email with no secret: a second managed identity, given to the web app,
#      that the app registration "FootballMGR server" trusts. The site then
#      signs in as that app registration with the identity's token instead of
#      a client secret, and Exchange still lets it send from its one mailbox
#      only. (Needs the app registration from scripts/m365/setup-mail.ps1, and
#      the right to change it: its owner, or an Application Administrator.)
#   5. The five GitHub Actions variables .github/workflows/azure-dev.yml reads,
#      set with the GitHub CLI if it is signed in, or printed to add by hand.
#
# Safe to run again: each step looks first and changes only what isn't there.
#
# Options:
#   --subscription NAME|ID  the Azure subscription to use (default: the current one)
#   --app NAME              the web app's name (default footballmgr-dev); its
#                           address is NAME-<letters>.australiaeast-01.azurewebsites.net
#   --mailbox ADDRESS       the mailbox the site sends from (asked if not given)
#   --mail-app NAME         the app registration it sends as (default "FootballMGR
#                           server"; a development site's own, if setup-mail.ps1
#                           made one with -AppName)
#   --skip-settings         don't ask for the settings to copy from Render
#   --skip-mail             don't set up email
#   --yes                   don't ask before making anything
set -euo pipefail

LOC="${LOC:-australiaeast}"
RG="${RG:-rg-footballmgr-dev}"
PLAN="${PLAN:-asp-footballmgr-dev}"
APP="${APP:-footballmgr-dev}"
RUNTIME="${RUNTIME:-NODE:24-lts}"
DEPLOY_ID="${DEPLOY_ID:-id-footballmgr-dev-deploy}"
MAIL_ID="${MAIL_ID:-id-footballmgr-dev-mail}"
MAIL_APP_NAME="${MAIL_APP_NAME:-FootballMGR server}"
GH_REPO="${GH_REPO:-damienmifsud/FootballManager}"
# GitHub's numbers for the owner and the repository, for the newer way GitHub
# names a job to Azure (repo:OWNER@ID/REPO@ID:...). Both ways are trusted.
GH_OWNER_ID="${GH_OWNER_ID:-202284515}"
GH_REPO_ID="${GH_REPO_ID:-1261889099}"
SUBSCRIPTION=""
MAILBOX="${MAILBOX:-}"
SKIP_SETTINGS=0
SKIP_MAIL=0
YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --subscription) SUBSCRIPTION="${2:?--subscription needs a name or id}"; shift 2 ;;
    --app) APP="${2:?--app needs a name}"; shift 2 ;;
    --mailbox) MAILBOX="${2:?--mailbox needs an address}"; shift 2 ;;
    --mail-app) MAIL_APP_NAME="${2:?--mail-app needs a name}"; shift 2 ;;
    --skip-settings) SKIP_SETTINGS=1; shift ;;
    --skip-mail) SKIP_MAIL=1; shift ;;
    --yes) YES=1; shift ;;
    -h|--help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0"; exit 0 ;;
    *) echo "Unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done

say() { printf '\n\033[36m-> %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
warn() { printf '\033[33m   %s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }

command -v az >/dev/null || die "The Azure CLI (az) isn't here. Run this in Azure Cloud Shell, Bash."
command -v jq >/dev/null || die "jq isn't here. Run this in Azure Cloud Shell, Bash."

# Settings go to Azure from a file only this user can read, never on a command
# line (az keeps a log of its command lines), and the file goes at the end.
umask 077
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Sets one of the web app's settings (an app setting) from a name and a value.
setting() {
  jq -n --arg n "$1" --arg v "$2" '[{name: $n, value: $v, slotSetting: false}]' > "$WORK/s.json"
  az webapp config appsettings set -g "$RG" -n "$APP" --settings "@$WORK/s.json" -o none
  rm -f "$WORK/s.json"
}

# Runs a command until it works, for up to three minutes: what was just made in
# Microsoft Entra can take a while to reach the rest of Azure.
retry() {
  local i
  for i in $(seq 1 18); do
    if "$@" 2>"$WORK/err"; then return 0; fi
    sleep 10
  done
  cat "$WORK/err" >&2
  return 1
}

# ---------------------------------------------------------------------------
say "Checking the subscription"
az account show -o none 2>/dev/null || die "Not signed in to Azure. In Cloud Shell you are already; elsewhere run: az login"
if [ -n "$SUBSCRIPTION" ] && ! az account set --subscription "$SUBSCRIPTION" 2>/dev/null; then
  note "The subscriptions you can use:"
  az account list --query "[].{name:name, id:id, state:state}" -o table | sed 's/^/     /'
  die "There's no subscription \"$SUBSCRIPTION\". Run again with --subscription and one of these names."
fi
SUB_NAME="$(az account show --query name -o tsv)"
SUB_ID="$(az account show --query id -o tsv)"
TENANT_ID="$(az account show --query tenantId -o tsv)"
ME="$(az account show --query user.name -o tsv)"
note "Subscription: $SUB_NAME ($SUB_ID)"
note "Signed in as: $ME"
ORG="$(az rest --method get --url "https://graph.microsoft.com/v1.0/organization" --query "value[0].{id:id,name:displayName}" -o json 2>/dev/null || true)"
if [ -n "$ORG" ]; then
  ORG_ID="$(jq -r .id <<<"$ORG")"
  note "Organisation: $(jq -r .name <<<"$ORG") ($ORG_ID)"
  [ "$ORG_ID" = "$TENANT_ID" ] || die "This subscription is in tenant $TENANT_ID, not your Microsoft 365 organisation's ($ORG_ID). Make the subscription signed in with your Microsoft 365 work account (README)."
else
  warn "Couldn't read the organisation's name; check the tenant above is your Microsoft 365 one (Entra admin center, Overview, Tenant ID)."
fi

MAIL_APP_ID=""
if [ "$SKIP_MAIL" = 0 ]; then
  MAIL_APP_ID="$(az ad app list --display-name "$MAIL_APP_NAME" --query "[?displayName=='$MAIL_APP_NAME'].appId | [0]" -o tsv 2>/dev/null || true)"
  if [ -z "$MAIL_APP_ID" ]; then
    warn "No app registration called \"$MAIL_APP_NAME\" here, so email is left out. Run scripts/m365/setup-mail.ps1 first, then this again."
    SKIP_MAIL=1
  else
    note "Email: \"$MAIL_APP_NAME\" ($MAIL_APP_ID)"
  fi
fi

if [ "$YES" = 0 ]; then
  printf '\nThis makes a B1 App Service plan in %s, billed to "%s" by the hour (check the price in the Azure pricing calculator). Go on? [y/N] ' "$LOC" "$SUB_NAME"
  read -r answer </dev/tty
  case "$answer" in y|Y|yes|Yes) ;; *) die "Nothing was changed." ;; esac
fi

for ns in Microsoft.Web Microsoft.ManagedIdentity; do
  az provider register --namespace "$ns" --wait -o none
done

# ---------------------------------------------------------------------------
say "The web app"
az group create --name "$RG" --location "$LOC" -o none
if ! az appservice plan show -g "$RG" -n "$PLAN" -o none 2>/dev/null; then
  az appservice plan create -g "$RG" -n "$PLAN" --location "$LOC" --is-linux --sku B1 -o none
  note "Made the plan $PLAN (B1, Linux)"
fi
if ! az webapp show -g "$RG" -n "$APP" -o none 2>/dev/null; then
  if ! az webapp list-runtimes --os linux -o tsv | grep -qix "$RUNTIME"; then
    note "Node versions on offer:"; az webapp list-runtimes --os linux -o tsv | grep -i '^node' | sed 's/^/     /'
    die "$RUNTIME isn't on offer. Run again with RUNTIME set to one of these."
  fi
  # TenantReuse: an address with letters of its own after the name, which no
  # one else can take if the app is ever deleted, and which comes back the
  # same if it is made again with the same name.
  az webapp create -g "$RG" -p "$PLAN" -n "$APP" --runtime "$RUNTIME" \
    --startup-file "node server.js" --https-only true --basic-auth Disabled \
    --domain-name-scope TenantReuse -o none
  note "Made the web app $APP"
fi
HOST="$(az webapp show -g "$RG" -n "$APP" --query defaultHostName -o tsv)"
SITE="https://$HOST"
APP_RES_ID="$(az webapp show -g "$RG" -n "$APP" --query id -o tsv)"
note "Its address: $SITE"

az webapp config set -g "$RG" -n "$APP" --startup-file "node server.js" --min-tls-version 1.2 \
  --ftps-state Disabled --always-on true --http20-enabled true -o none
az webapp config set -g "$RG" -n "$APP" --generic-configurations '{"healthCheckPath": "/robots.txt"}' -o none
az webapp update -g "$RG" -n "$APP" --https-only true --client-affinity-enabled false -o none
for p in ftp scm; do
  az resource update -g "$RG" --namespace Microsoft.Web --resource-type basicPublishingCredentialsPolicies \
    --parent "sites/$APP" --name "$p" --set properties.allow=false -o none
done
az webapp log config -g "$RG" -n "$APP" --docker-container-logging filesystem -o none
note "HTTPS only, TLS 1.2+, no FTP, no publishing passwords, always on, logs kept"

# ---------------------------------------------------------------------------
say "The web app's settings"
# Settings that aren't secret. PORT is App Service's own; HOSTNAME makes the
# site listen on every address in its container; the package is built by
# GitHub Actions, so App Service doesn't build it again.
jq -n '[
  {name: "APP_ENV", value: "development"},
  {name: "HOSTNAME", value: "0.0.0.0"},
  {name: "SCM_DO_BUILD_DURING_DEPLOYMENT", value: "false"},
  {name: "NEXT_TELEMETRY_DISABLED", value: "1"}
] | map(. + {slotSetting: false})' > "$WORK/base.json"
az webapp config appsettings set -g "$RG" -n "$APP" --settings "@$WORK/base.json" -o none
rm -f "$WORK/base.json"
# The site's own address, unless it has one already (a domain of its own,
# set by hand, is kept).
if ! az webapp config appsettings list -g "$RG" -n "$APP" --query "[].name" -o tsv | grep -qx AUTH_URL; then
  setting AUTH_URL "$SITE"
fi
note "APP_ENV=development, AUTH_URL=$(az webapp config appsettings list -g "$RG" -n "$APP" --query "[?name=='AUTH_URL'].value | [0]" -o tsv)"

if [ "$SKIP_SETTINGS" = 0 ]; then
  HAVE="$(az webapp config appsettings list -g "$RG" -n "$APP" --query "[].name" -o tsv)"
  has() { grep -qx "$1" <<<"$HAVE"; }
  note "Copy these from the Render development service (Environment). Enter leaves one out;"
  note "the ones marked * are typed unseen. Ones already set here aren't asked again."
  # name | what it is | secret? | make one if left empty?
  while IFS='|' read -r name what secret make; do
    has "$name" && continue
    if [ "$make" = 1 ]; then what="$what (Enter makes a new one)"; fi
    if [ "$secret" = 1 ]; then
      printf '   * %s, %s: ' "$name" "$what"; read -rs value </dev/tty; echo
    else
      printf '   %s, %s: ' "$name" "$what"; read -r value </dev/tty
    fi
    if [ -z "$value" ] && [ "$make" = 1 ]; then value="$(openssl rand -base64 33 | tr -d '\n/+=')"; fi
    [ -n "$value" ] && setting "$name" "$value"
    unset value
  done <<'EOF'
UPSTASH_REDIS_REST_URL|the DEVELOPMENT database's REST URL, never the real site's|0|0
UPSTASH_REDIS_REST_TOKEN|the development database's REST token|1|0
AUTH_SECRET|signs sign-ins|1|1
CALENDAR_KEY|the calendar key|1|1
CRON_SECRET|the scheduled jobs' key|1|1
ADMIN_EMAILS|as on the real site|0|0
AUTH_RESEND_KEY|for sign-in links by email|1|0
AUTH_EMAIL_FROM|who sign-in links come from|0|0
AUTH_GOOGLE_ID|Google sign-in|0|0
AUTH_GOOGLE_SECRET|Google sign-in|1|0
AUTH_MICROSOFT_ENTRA_ID_ID|Microsoft sign-in|0|0
AUTH_MICROSOFT_ENTRA_ID_SECRET|Microsoft sign-in|1|0
AUTH_MICROSOFT_ENTRA_ID_ISSUER|Microsoft sign-in|0|0
AUTH_APPLE_ID|Apple sign-in|0|0
AUTH_APPLE_TEAM_ID|Apple sign-in|0|0
AUTH_APPLE_KEY_ID|Apple sign-in|0|0
AUTH_APPLE_PRIVATE_KEY|Apple sign-in|1|0
WHATSAPP_TOKEN|sign-in codes on WhatsApp|1|0
WHATSAPP_PHONE_NUMBER_ID|sign-in codes on WhatsApp|0|0
WHATSAPP_TEMPLATE|sign-in codes on WhatsApp|0|0
SITE_CLUB|olympic-fc, or none|0|0
ANTHROPIC_API_KEY|for Ask|1|0
REGISTER_INTEREST_EMAILS|to try the register interest emails|0|0
EOF
fi

# ---------------------------------------------------------------------------
say "The identity GitHub Actions deploys as"
az identity create -g "$RG" -n "$DEPLOY_ID" -l "$LOC" -o none
DEPLOY_CLIENT_ID="$(az identity show -g "$RG" -n "$DEPLOY_ID" --query clientId -o tsv)"
DEPLOY_PRINCIPAL_ID="$(az identity show -g "$RG" -n "$DEPLOY_ID" --query principalId -o tsv)"
trust() { # name, subject
  if ! az identity federated-credential show -g "$RG" --identity-name "$DEPLOY_ID" -n "$1" -o none 2>/dev/null; then
    az identity federated-credential create -g "$RG" --identity-name "$DEPLOY_ID" -n "$1" \
      --issuer "https://token.actions.githubusercontent.com" --subject "$2" \
      --audiences "api://AzureADTokenExchange" -o none
  fi
  note "Trusts $2"
}
OWNER="${GH_REPO%%/*}"; REPO="${GH_REPO#*/}"
trust github-dev-branch "repo:$GH_REPO:ref:refs/heads/dev"
trust github-dev-branch-ids "repo:$OWNER@$GH_OWNER_ID/$REPO@$GH_REPO_ID:ref:refs/heads/dev"
if [ "$(az role assignment list --scope "$APP_RES_ID" --query "[?principalId=='$DEPLOY_PRINCIPAL_ID' && roleDefinitionName=='Website Contributor'] | length(@)" -o tsv)" = 0 ]; then
  retry az role assignment create --assignee-object-id "$DEPLOY_PRINCIPAL_ID" --assignee-principal-type ServicePrincipal \
    --role "Website Contributor" --scope "$APP_RES_ID" -o none
fi
note "May deploy to $APP and nothing else (Website Contributor on the web app)"

# ---------------------------------------------------------------------------
if [ "$SKIP_MAIL" = 0 ]; then
  say "Email with no secret"
  az identity create -g "$RG" -n "$MAIL_ID" -l "$LOC" -o none
  MAIL_CLIENT_ID="$(az identity show -g "$RG" -n "$MAIL_ID" --query clientId -o tsv)"
  MAIL_PRINCIPAL_ID="$(az identity show -g "$RG" -n "$MAIL_ID" --query principalId -o tsv)"
  MAIL_RES_ID="$(az identity show -g "$RG" -n "$MAIL_ID" --query id -o tsv)"
  az webapp identity assign -g "$RG" -n "$APP" --identities "$MAIL_RES_ID" -o none
  note "The web app has the identity $MAIL_ID"
  FIC_NAME="footballmgr-dev-appservice-mail"
  if [ "$(az ad app federated-credential list --id "$MAIL_APP_ID" --query "[?name=='$FIC_NAME'] | length(@)" -o tsv)" = 0 ]; then
    jq -n --arg name "$FIC_NAME" --arg tenant "$TENANT_ID" --arg sub "$MAIL_PRINCIPAL_ID" '{
      name: $name,
      issuer: ("https://login.microsoftonline.com/" + $tenant + "/v2.0"),
      subject: $sub,
      description: "The development site on Azure App Service sends email as this app",
      audiences: ["api://AzureADTokenExchange"]
    }' > "$WORK/fic.json"
    az ad app federated-credential create --id "$MAIL_APP_ID" --parameters "$WORK/fic.json" -o none
  fi
  note "\"$MAIL_APP_NAME\" trusts that identity"
  setting M365_TENANT_ID "$TENANT_ID"
  setting M365_CLIENT_ID "$MAIL_APP_ID"
  setting M365_MANAGED_IDENTITY_CLIENT_ID "$MAIL_CLIENT_ID"
  if [ -z "$MAILBOX" ]; then
    MAILBOX="$(az webapp config appsettings list -g "$RG" -n "$APP" --query "[?name=='M365_MAILBOX'].value | [0]" -o tsv)"
  fi
  if [ -z "$MAILBOX" ]; then
    printf '   The mailbox the site sends from (as setup-mail.ps1 was given, like hello@footballmgr.au): '
    read -r MAILBOX </dev/tty
  fi
  [ -n "$MAILBOX" ] && setting M365_MAILBOX "$MAILBOX"
  # The identity replaces the secret here; leaving one would keep it in use.
  if az webapp config appsettings list -g "$RG" -n "$APP" --query "[].name" -o tsv | grep -qx M365_CLIENT_SECRET; then
    az webapp config appsettings delete -g "$RG" -n "$APP" --setting-names M365_CLIENT_SECRET -o none
    note "Took M365_CLIENT_SECRET off: the identity is used instead"
  fi
  note "The site signs in as \"$MAIL_APP_NAME\" with the identity's token, no secret"
fi

# ---------------------------------------------------------------------------
say "GitHub Actions variables"
VARS="AZURE_CLIENT_ID=$DEPLOY_CLIENT_ID
AZURE_TENANT_ID=$TENANT_ID
AZURE_SUBSCRIPTION_ID=$SUB_ID
AZURE_WEBAPP_NAME=$APP
AZURE_RESOURCE_GROUP=$RG"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  while IFS='=' read -r k v; do gh variable set "$k" --repo "$GH_REPO" --body "$v"; done <<<"$VARS"
  note "Set on $GH_REPO"
else
  note "Add these in GitHub ($GH_REPO, Settings, Secrets and variables, Actions, Variables, New repository variable),"
  note "or run 'gh auth login' and this script again. None of them is a secret."
  while IFS= read -r line; do note "  $line"; done <<<"$VARS"
fi

# ---------------------------------------------------------------------------
say "Done. The development site will be at $SITE"
cat <<EOF
   Next:
   1. Deploy it: the next push to dev does (or, once the workflow is on main,
      GitHub, Actions, "Development site on Azure", Run workflow on dev).
      After that, every push to dev deploys it.
   2. Sign-in with Google or Microsoft: add these to the same apps as the Render
      development site's (README, "A development site"):
        $SITE/api/auth/callback/google
        $SITE/api/auth/callback/microsoft-entra-id
   3. Open $SITE and sign in. /connect has the address to give an assistant:
        $SITE/api/mcp
   4. Set a budget: Cost Management, Budgets, Add (README).
   5. When it all works, turn off Auto-Deploy on the Render development service.
   Logs: az webapp log tail -g $RG -n $APP
   To take it all down: az group delete -n $RG, remove the federated credential
   footballmgr-dev-appservice-mail from "$MAIL_APP_NAME", and delete the AZURE_
   variables from GitHub (or every push to dev tries to deploy and fails).
EOF
