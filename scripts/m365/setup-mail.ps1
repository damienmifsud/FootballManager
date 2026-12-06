<#
.SYNOPSIS
  Sets up FootballMGR's email in Microsoft 365, once (README, "Email from Microsoft 365").

.DESCRIPTION
  Run it as a Microsoft 365 admin (a Global Administrator, or an Application
  Administrator who is also an Exchange Administrator). It signs in twice, to
  Exchange Online and to Microsoft Entra: each sign-in shows a code to enter at
  https://microsoft.com/devicelogin, on any device, within 15 minutes. Then it:

   1. Makes the app registration "FootballMGR server" in Microsoft Entra: the
      website server's own identity. It gets no permissions in Entra.
   2. Makes the shared mailbox the site sends from (a shared mailbox needs no
      licence). If the address is an alias on -Owner's mailbox, it's moved off
      there first. If it's nobody's yet but -Owner has others on the same domain,
      it stops, in case one of those was meant, unless -NewAddress says it's new.
      -Owner gets full access and Send As, so the mailbox shows in their Outlook
      and they can send from it.
   3. Lets the app send mail from that one mailbox and no other: Exchange Online
      RBAC for Applications, the "Application Mail.Send" role over a management
      scope that holds just that mailbox. Then checks that the app can send from
      the mailbox and can't from -Owner's.
   4. Prints the settings for Render.

  Nothing changes until both sign-ins are done and the address is checked. The
  sign-ins are kept in memory only, and end with the script. It makes no client
  secret: make that in the Microsoft Entra admin center and paste it straight
  into Render, as step 4 says, so it's never anywhere else.

  Safe to run again: each step looks first, and changes only what isn't right.

.EXAMPLE
  ./setup-mail.ps1 -Mailbox hello@footballmgr.au -Owner you@example.com
#>
[CmdletBinding()]
param(
  # The address the site sends from.
  [Parameter(Mandatory)][string]$Mailbox,
  # Who looks after the mailbox: their address in this Microsoft 365 organisation.
  [Parameter(Mandatory)][string]$Owner,
  # The name the site's emails come from.
  [string]$DisplayName = "FootballMGR",
  [string]$AppName = "FootballMGR server",
  # The address is new: make it, and leave -Owner's other addresses on its domain where they are.
  [switch]$NewAddress
)
$ErrorActionPreference = "Stop"
$MailboxName = "FootballMGR mailbox"
$ScopeName = "FootballMGR mailbox only"
$AssignmentName = "FootballMGR server sends from its mailbox"
$Login = "https://login.microsoftonline.com/organizations/oauth2/v2.0"

function Say([string]$text) { Write-Host "-> $text" -ForegroundColor Cyan }
# What a Get- cmdlet finds, or nothing: some Exchange Online cmdlets stop the
# script for "not found", whatever -ErrorAction says.
function Find([scriptblock]$get) { try { & $get } catch { $null } }
# Runs $do until it works, for up to five minutes: what was just made or changed
# in Microsoft Entra or Exchange Online can take a while to reach the rest of it.
# With $only, only an error whose message matches it is tried again.
function Retry([string]$what, [scriptblock]$do, [string]$only = ".") {
  $until = (Get-Date).AddMinutes(5)
  while ($true) {
    try { return & $do } catch {
      if ((Get-Date) -gt $until -or $_.Exception.Message -notmatch $only) { throw }
      Write-Host "   $what isn't ready yet. Trying again in 15 seconds."
      Start-Sleep -Seconds 15
    }
  }
}

# A sign-in with a code, which the script asks Microsoft for itself and waits on
# for as long as the code lasts (Microsoft Graph's module gives up on its own
# after two minutes). $client is Microsoft's own app for that service.
function Start-SignIn([string]$service, [string]$client, [string]$scope) {
  $code = Invoke-RestMethod -Method Post -Uri "$Login/devicecode" -Body @{ client_id = $client; scope = $scope }
  Write-Host "   $($service): enter the code $($code.user_code) at $($code.verification_uri)"
  [pscustomobject]@{ Service = $service; Client = $client; DeviceCode = $code.device_code; Wait = [int]$code.interval; Until = (Get-Date).AddSeconds([int]$code.expires_in) }
}
# Waits for that sign-in, and answers its access token.
function Complete-SignIn($signIn) {
  $nudge = (Get-Date).AddMinutes(1)
  while ($true) {
    try {
      $token = (Invoke-RestMethod -Method Post -Uri "$Login/token" -Body @{ grant_type = "urn:ietf:params:oauth:grant-type:device_code"; client_id = $signIn.Client; device_code = $signIn.DeviceCode }).access_token
      Say "Signed in to $($signIn.Service)"
      return $token
    } catch {
      $failure = $_
      $why = try { ($failure.ErrorDetails.Message | ConvertFrom-Json).error } catch { $null }
      if ($why -eq "slow_down") { $signIn.Wait += 5 }
      elseif ($why -eq "expired_token") { $signIn.Until = Get-Date }
      elseif ($why -ne "authorization_pending") { throw "The $($signIn.Service) sign-in didn't work: $(if ($why) { $why } else { $failure.Exception.Message })" }
    }
    if ((Get-Date) -ge $signIn.Until) { throw "The $($signIn.Service) code ran out before its sign-in was done. Run this again." }
    if ((Get-Date) -ge $nudge) {
      Write-Host "   Still waiting for the $($signIn.Service) sign-in."
      $nudge = (Get-Date).AddMinutes(1)
    }
    Start-Sleep -Seconds $signIn.Wait
  }
}
# What a token says about itself: its organisation (tid) and who signed in.
function Read-Token([string]$token) {
  $part = $token.Split(".")[1].Replace("-", "+").Replace("_", "/")
  $part += "=" * ((4 - $part.Length % 4) % 4)
  [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json
}
# Microsoft Graph, with the Entra sign-in.
function Graph([string]$method, [string]$path, $body) {
  $call = @{ Method = $method; Uri = "https://graph.microsoft.com/v1.0$path"; Headers = @{ Authorization = "Bearer $graphToken" } }
  if ($body) { $call.Body = ConvertTo-Json $body -Depth 5; $call.ContentType = "application/json" }
  Invoke-RestMethod @call
}
# Exchange Online answers some properties as text ("True", "False"), so this
# script compares them as text: the text "False" would count as true.

# Who has -Mailbox now: "shared" (it's the shared mailbox already), "alias" (an
# alias on -Owner's mailbox, to move) or "new" (nobody's). Stops if it's anyone
# else's, or if it's new while -Owner has another address on its domain, which
# is most likely the one that was meant, unless -NewAddress says it's new.
function Get-AddressState($ownerMailbox) {
  $holders = @(Get-Recipient -Filter "EmailAddresses -eq '$Mailbox'" -ResultSize 2)
  if ($holders.Count -gt 1) { throw "$Mailbox is on more than one recipient. Sort that out, then run this again." }
  $holder = $holders | Select-Object -First 1
  if ($holder) {
    $primary = "$($holder.PrimarySmtpAddress)"
    if ("$($holder.RecipientTypeDetails)" -eq "SharedMailbox" -and $primary -eq $Mailbox) { return "shared" }
    if ("$($holder.ExternalDirectoryObjectId)" -eq "$($ownerMailbox.ExternalDirectoryObjectId)" -and $primary -ne $Mailbox) { return "alias" }
    throw "$Mailbox belongs to $($holder.DisplayName) ($($holder.RecipientTypeDetails)). Free it or pick another address, then run this again."
  }
  $domain = $Mailbox.Split("@")[-1]
  $ownerOnDomain = @($ownerMailbox.EmailAddresses | Where-Object { $_ -like "smtp:*@$domain" } | ForEach-Object { $_.Substring(5) })
  if ($ownerOnDomain.Count -and -not $NewAddress) {
    throw "$Mailbox isn't anyone's address yet, but $Owner has $($ownerOnDomain -join ', '). To make $Mailbox as a new address and leave those where they are, run this again with -NewAddress. To move one of those into the shared mailbox instead, run this again with -Mailbox set to it."
  }
  "new"
}
# The app's roles that reach a mailbox, as Exchange works them out.
function Get-Reach([string]$appId, [string]$resource) {
  @(Test-ServicePrincipalAuthorization -Identity $appId -Resource $resource | Where-Object { "$($_.InScope)" -eq "True" })
}

if (-not (Get-Module -ListAvailable -Name ExchangeOnlineManagement)) {
  Say "Installing the ExchangeOnlineManagement module (for you only)"
  Install-Module ExchangeOnlineManagement -Scope CurrentUser -Force -AllowClobber
}

# Sign in, twice --------------------------------------------------------------

Say "Two sign-ins, with your admin account: at https://microsoft.com/devicelogin, enter each code below. Each lasts 15 minutes."
$exchangeSignIn = Start-SignIn "Exchange Online" "fb78d390-0c51-40cd-8e17-fdbfab77341b" "https://outlook.office365.com/.default"
$entraSignIn = Start-SignIn "Microsoft Entra" "14d82eec-204b-4c2f-b7e8-296a70dab67e" "https://graph.microsoft.com/Application.ReadWrite.All"

$exchangeToken = Complete-SignIn $exchangeSignIn
$signedIn = Read-Token $exchangeToken
$tenantId = $signedIn.tid
$admin = if ($signedIn.upn) { $signedIn.upn } else { $signedIn.unique_name }
Connect-ExchangeOnline -AccessToken $exchangeToken -UserPrincipalName $admin -ShowBanner:$false
Say "Connected to Exchange Online"

# Before anything changes: who has the address now, as their main address or an alias?
$ownerMailbox = Get-Mailbox -Identity $Owner
$address = Get-AddressState $ownerMailbox
Say "Checked the address: $(@{ shared = 'it is the shared mailbox already'; alias = "an alias on $Owner's mailbox, to move"; new = 'new' }[$address])"

# 1. The app registration ------------------------------------------------------

$graphToken = Complete-SignIn $entraSignIn
if ((Read-Token $graphToken).tid -ne $tenantId) { throw "The two sign-ins were to different Microsoft 365 organisations. Run this again, and sign in to the same one both times." }

$apps = @((Graph GET "/applications?`$filter=$([uri]::EscapeDataString("displayName eq '$AppName'"))&`$select=id,appId,requiredResourceAccess").value)
if ($apps.Count -gt 1) { throw "More than one app registration is called '$AppName'. Delete or rename the spare one, then run this again." }
$app = $apps | Select-Object -First 1
if ($app) {
  Say "The app registration '$AppName' is there already"
} else {
  Say "Making the app registration '$AppName'"
  $app = Graph POST "/applications" @{
    displayName = $AppName
    signInAudience = "AzureADMyOrg"
    notes = "FootballMGR's website server. It sends email from $Mailbox only, through Exchange Online RBAC for Applications, so it needs no API permissions here: don't add any."
  }
}
$sp = @((Graph GET "/servicePrincipals?`$filter=$([uri]::EscapeDataString("appId eq '$($app.appId)'"))&`$select=id,appId").value) | Select-Object -First 1
if (-not $sp) { $sp = Retry "The new app registration" { Graph POST "/servicePrincipals" @{ appId = $app.appId } } }

# A permission given in Entra reaches every mailbox, past the scope in step 3.
$granted = @((Graph GET "/servicePrincipals/$($sp.id)/appRoleAssignments").value)
if ($granted.Count -or @($app.requiredResourceAccess).Count) {
  Write-Warning "'$AppName' has API permissions in Microsoft Entra. Remove them (App registrations > $AppName > API permissions): one given there reaches every mailbox, whatever step 3 allows."
}

# 2. The shared mailbox --------------------------------------------------------

if ($address -eq "shared") {
  Say "The shared mailbox $Mailbox is there already"
} else {
  if ($address -eq "alias") {
    Say "Moving $Mailbox off $($ownerMailbox.PrimarySmtpAddress), where it's an alias"
    $stored = @($ownerMailbox.EmailAddresses | Where-Object { $_ -ieq "smtp:$Mailbox" })
    Set-Mailbox -Identity $Owner -EmailAddresses @{ remove = $stored }
  }
  Say "Making the shared mailbox $Mailbox ('$DisplayName')"
  # Just after it comes off the alias, the address can take a minute to come free.
  Retry "The address $Mailbox" { New-Mailbox -Shared -Name $MailboxName -DisplayName $DisplayName -PrimarySmtpAddress $Mailbox | Out-Null } "proxy address|already being used"
}
Retry "The shared mailbox" { Get-Mailbox -Identity $Mailbox | Out-Null }

$full = @(Find { Get-MailboxPermission -Identity $Mailbox -User $Owner } | Where-Object { "$($_.Deny)" -ne "True" -and "$($_.AccessRights)" -match "FullAccess" })
if (-not $full.Count) {
  Say "Giving $Owner full access to $Mailbox (it appears in their Outlook)"
  Add-MailboxPermission -Identity $Mailbox -User $Owner -AccessRights FullAccess -InheritanceType All -AutoMapping $true | Out-Null
}
$sendAs = @(Find { Get-RecipientPermission -Identity $Mailbox -Trustee $Owner } | Where-Object { "$($_.AccessRights)" -match "SendAs" })
if (-not $sendAs.Count) {
  Say "Letting $Owner send as $Mailbox"
  Add-RecipientPermission -Identity $Mailbox -Trustee $Owner -AccessRights SendAs -Confirm:$false | Out-Null
}

# 3. The app may send from that mailbox, and no other --------------------------

if (-not (Find { Get-ServicePrincipal -Identity $app.AppId })) {
  Say "Telling Exchange about '$AppName'"
  # Exchange learns of an app registration from Entra, which can take a few minutes.
  Retry "'$AppName', for Exchange," { New-ServicePrincipal -AppId $app.AppId -ObjectId $sp.Id -DisplayName $AppName | Out-Null }
}
# The mailbox by its address, which only one recipient can have. Written as
# Exchange keeps it, so a second run finds it unchanged.
$filter = "EmailAddresses -eq 'smtp:$Mailbox'"
$scope = Find { Get-ManagementScope -Identity $ScopeName }
if (-not $scope) {
  Say "Making the management scope '$ScopeName'"
  New-ManagementScope -Name $ScopeName -RecipientRestrictionFilter $filter | Out-Null
} elseif ($scope.RecipientFilter -ne $filter) {
  Say "Pointing the management scope '$ScopeName' at $Mailbox"
  Set-ManagementScope -Identity $ScopeName -RecipientRestrictionFilter $filter
}
if (-not (Find { Get-ManagementRoleAssignment -Identity $AssignmentName })) {
  Say "Letting '$AppName' send from $Mailbox"
  New-ManagementRoleAssignment -Name $AssignmentName -Role "Application Mail.Send" -App $app.AppId -CustomResourceScope $ScopeName | Out-Null
}

$here = @(Get-Reach $app.AppId $Mailbox | Where-Object { $_.RoleName -eq "Application Mail.Send" })
$there = @(Get-Reach $app.AppId $Owner)
if (-not $here.Count) { throw "Exchange doesn't let '$AppName' send from $Mailbox. Run this again; if it says so again, look at Get-ManagementRoleAssignment -Identity '$AssignmentName'." }
if ($there.Count) { throw "'$AppName' can reach $Owner's mailbox ($(($there.RoleName) -join ', ')). Remove that role assignment: it should reach $Mailbox only." }
Say "Checked: '$AppName' can send from $Mailbox, and can't reach $Owner's mailbox"

# 4. Render's settings ------------------------------------------------------------

Disconnect-ExchangeOnline -Confirm:$false

Write-Host ""
Write-Host "Done. In Render, under Environment, on the live site and on the development site, add:" -ForegroundColor Green
Write-Host "  M365_TENANT_ID = $tenantId"
Write-Host "  M365_CLIENT_ID = $($app.AppId)"
Write-Host "  M365_MAILBOX   = $Mailbox"
Write-Host "  M365_CLIENT_SECRET: make one now in https://entra.microsoft.com, at Applications >"
Write-Host "    App registrations > $AppName > Certificates & secrets > New client secret."
Write-Host "    Copy its Value (it's shown once) straight into Render."
Write-Host "Exchange can take up to two hours before it lets the app send for the first time."
