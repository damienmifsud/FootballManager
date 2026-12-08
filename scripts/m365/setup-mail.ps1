<#
.SYNOPSIS
  Sets up FootballMGR's email in Microsoft 365, once (README, "Email from Microsoft 365").

.DESCRIPTION
  Run it in PowerShell 7 (pwsh), as a Microsoft 365 admin (a Global
  Administrator, or an Application Administrator who is also an Exchange
  Administrator). It signs in twice, to Exchange Online and to Microsoft Entra:
  each sign-in shows a code to enter at https://microsoft.com/devicelogin, on
  any device, within 15 minutes. Then it:

   1. Makes the app registration "FootballMGR server" in Microsoft Entra: the
      website server's own identity. It gets no permissions in Entra, and the
      script stops if it has any, as one given there reaches every mailbox.
   2. Makes the shared mailbox the site sends from (a shared mailbox needs no
      licence), and blocks sign-in to its own account, which no one needs. If
      the address is an alias on -Owner's mailbox, it's moved off there first,
      and put back if the mailbox can't be made. If it's nobody's yet but
      -Owner has other addresses on the same domain, it stops, in case one of
      those was meant, unless -NewAddress says it's new. -Owner gets full
      access and Send As, so the mailbox shows in their Outlook and they can
      send from it.
   3. Lets the app send mail from that one mailbox and do nothing else:
      Exchange Online RBAC for Applications, the "Application Mail.Send" role
      over a management scope that holds the mailbox with that address. Then
      checks with Exchange that this is all the app may do, and that it can't
      reach -Owner's mailbox.
      With -PlansAddress (session plans by email) the app may also read and
      file mail in one mailbox ("Application Mail.ReadWrite"): -Mailbox itself
      when -PlansAddress is the same address, or else a shared mailbox of its
      own made for that address, and then not -Mailbox. Never any other.
   4. Prints the settings for Render.

  Nothing changes until both sign-ins are done and what's there already is
  checked: who has the address, and what the app may do already. Step 3's
  check with Exchange comes after the changes, as it checks them. The
  sign-ins are kept in memory only, and end with the script. The first time,
  Microsoft asks you to let "Microsoft Graph Command Line Tools" manage app
  registrations for you: that consent stays on your account afterwards (see it
  in the Microsoft Entra admin center, under Enterprise applications), and
  gives the site nothing. It makes no client secret: make that in the
  Microsoft Entra admin center and paste it straight into Render, as step 4
  says, so it's never anywhere else.

  Safe to run again: each step looks first, and changes only what isn't right.
  A second app (a development site's own, say) gets its own mailbox, scope and
  role assignment, named after it: run this with -AppName and its own -Mailbox.

.EXAMPLE
  pwsh ./setup-mail.ps1 -Mailbox hello@footballmgr.au -Owner you@example.com
#>
[CmdletBinding()]
param(
  # The address the site sends from.
  [Parameter(Mandatory)][ValidatePattern('^[^@\s]+@[^@\s]+\.[^@\s]+$')][string]$Mailbox,
  # Who looks after the mailbox: their address in this Microsoft 365 organisation.
  [Parameter(Mandatory)][string]$Owner,
  # The name the site's emails come from.
  [string]$DisplayName = "FootballMGR",
  # The app registration's name: the website server's identity.
  [ValidateLength(1, 40)][string]$AppName = "FootballMGR server",
  # The address is new: make it, and leave -Owner's other addresses on its domain where they are.
  [switch]$NewAddress,
  # Session plans by email (README, "Session plans by email"): the address
  # plans are sent to. The same as -Mailbox: the app may also read and file
  # mail in that mailbox. Another address: it gets a shared mailbox of its own,
  # and the app reads that one and not -Mailbox. Without it, the app may only
  # send. (Never an alias of -Mailbox: Exchange shows mail sent to an alias from
  # inside the organisation as sent to the main address.)
  [ValidatePattern('^[^@\s]+@[^@\s]+\.[^@\s]+$')][string]$PlansAddress
)
$ErrorActionPreference = "Stop"
# Exchange Online's cmdlets are functions in a module that Connect-ExchangeOnline
# makes. Run from a prompt, they don't see this script's $ErrorActionPreference,
# and a failure only writes an error and carries on. So each Exchange cmdlet the
# script runs is told to stop on an error itself, and a failure is never taken
# for success. Only those, so nothing else changes inside Microsoft's modules.
$PSDefaultParameterValues = @{
  "*-Mailbox*:ErrorAction" = "Stop"
  "*-Recipient*:ErrorAction" = "Stop"
  "*-ServicePrincipal*:ErrorAction" = "Stop"
  "*-Management*:ErrorAction" = "Stop"
}

# Exchange's names for what the script makes, after the app, so a second app
# gets its own. The first app's keep the names they were made with.
$named = if ($AppName -eq "FootballMGR server") { "FootballMGR" } else { $AppName }
if ($named -eq "FootballMGR" -and $AppName -ne "FootballMGR server") {
  throw "-AppName '$AppName' would give it the first app's names in Exchange ('FootballMGR mailbox' and 'FootballMGR mailbox only'), so it would share that app's mailbox. Pick another name, such as 'FootballMGR dev'. If it is the first app and you renamed it to this, rename it to something else in Microsoft Entra and run this with that name."
}
$MailboxName = "$named mailbox"
$ScopeName = "$named mailbox only"
$AssignmentName = "$AppName sends from its mailbox"
$Role = "Application Mail.Send"
# Only with -PlansAddress: to read mail sent to that address, mark it read and
# file it. The least Exchange has for that; over a scope of its own that holds
# the plans mailbox alone.
$ReadRole = "Application Mail.ReadWrite"
$ReadAssignmentName = "$AppName reads its mailbox"
$PlansMailboxName = "$named plans"
$PlansScopeName = "$named plans only"
$plansFilter = if ($PlansAddress) { "EmailAddresses -eq $(Quote "smtp:$PlansAddress")" } else { "" }
# Whether the management scope called $scopeCalled holds the plans mailbox alone.
function Test-PlansScope([string]$scopeCalled) {
  [bool]($PlansAddress -and $scopeCalled -and "$((Find { Get-ManagementScope -Identity $scopeCalled }).RecipientFilter)" -eq $plansFilter)
}
$Login = "https://login.microsoftonline.com/organizations/oauth2/v2.0"

function Say([string]$text) { Write-Host "-> $text" -ForegroundColor Cyan }
# A value in an Exchange filter or a Graph $filter, in single quotes, with any
# ' in it doubled, as both need.
function Quote([string]$value) { "'" + $value.Replace("'", "''") + "'" }
# What an error says: the exception's message, and the body of a web answer.
function Words($failure) { "$($failure.Exception.Message) $($failure.ErrorDetails.Message)".Trim() }
# What a Get- cmdlet finds, or nothing when there's nothing to find. Any other
# error (a lost connection, a missing permission) stops the script, so it's
# never taken for "not there".
function Find([scriptblock]$get) {
  try { & $get } catch {
    if ("$($_.CategoryInfo.Category)" -eq "ObjectNotFound" -or (Words $_) -match "couldn't be found") { return }
    throw
  }
}
# Runs $do until it works, for up to five minutes: what was just made or changed
# in Microsoft Entra or Exchange Online can take a while to reach the rest of it.
# Only an error whose words match $only is tried again.
function Retry([string]$what, [scriptblock]$do, [string]$only = ".") {
  $until = (Get-Date).AddMinutes(5)
  while ($true) {
    try { return & $do } catch {
      if ((Get-Date) -gt $until -or (Words $_) -notmatch $only) { throw }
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
      $answer = try { $failure.ErrorDetails.Message | ConvertFrom-Json } catch { $null }
      $why = $answer.error
      if ($why -eq "slow_down") { $signIn.Wait += 5 }
      elseif ($why -eq "expired_token") { $signIn.Until = Get-Date }
      elseif ($why -ne "authorization_pending") {
        # Microsoft's own words, with its AADSTS number, say why.
        $words = if ($answer.error_description) { $answer.error_description } elseif ($why) { $why } else { $failure.Exception.Message }
        $hint = if ("$words" -match "AADSTS53003|Conditional Access") { " If your organisation's Conditional Access blocks signing in with a code, see the README's 'Email from Microsoft 365'." } else { "" }
        throw "The $($signIn.Service) sign-in didn't work: $words$hint"
      }
    }
    if ((Get-Date) -ge $signIn.Until) { throw "The $($signIn.Service) code ran out before its sign-in was done. Run this again." }
    if ((Get-Date) -ge $nudge) {
      Write-Host "   Still waiting for the $($signIn.Service) sign-in."
      $nudge = (Get-Date).AddMinutes(1)
    }
    Start-Sleep -Seconds $signIn.Wait
  }
}
# What a token says about itself: its organisation (tid) and who signed in
# (upn, oid), or nothing if it can't be read. Microsoft doesn't promise what
# its tokens hold, so one that doesn't say stops the script (Unreadable)
# before anything changes, rather than letting it go on without.
function Read-Token([string]$token) {
  try {
    $part = $token.Split(".")[1].Replace("-", "+").Replace("_", "/")
    $part += "=" * ((4 - $part.Length % 4) % 4)
    [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json
  } catch { $null }
}
function Unreadable([string]$service) {
  "The $service sign-in worked, but this script can't tell from it which organisation and account it's for (Microsoft doesn't promise what its sign-ins hold). Nothing has changed: the script needs updating to find that out another way."
}
# Microsoft Graph, with the Entra sign-in. Bodies go as UTF-8, which Windows
# PowerShell does only when the content type says so.
function Graph([string]$method, [string]$path, $body) {
  $call = @{ Method = $method; Uri = "https://graph.microsoft.com/v1.0$path"; Headers = @{ Authorization = "Bearer $graphToken" } }
  if ($body) { $call.Body = ConvertTo-Json $body -Depth 5; $call.ContentType = "application/json; charset=utf-8" }
  Invoke-RestMethod @call
}
# Graph's answer while what was just made hasn't reached the rest of Entra.
$NotThereYet = "404|Not ?Found|does not exist|does not reference a valid application"
# Exchange Online answers some properties as text ("True", "False"), so this
# script compares them as text: the text "False" would count as true.

# The recipients an Exchange filter finds. Exchange Online's Get-Recipient
# leaves Microsoft 365 groups out unless it's asked for them, so they're asked
# for too: a group's address can't go on a mailbox either.
function Find-Recipients([string]$filter, [int]$size) {
  $found = [ordered]@{}
  foreach ($r in @(Get-Recipient -Filter $filter -ResultSize $size) + @(Get-Recipient -RecipientTypeDetails GroupMailbox -Filter $filter -ResultSize $size)) {
    if (-not $r) { continue }
    # One that's in both answers counts once.
    $key = if ("$($r.Guid)") { "$($r.Guid)" } else { "#$($found.Count)" }
    $found[$key] = $r
  }
  @($found.Values)
}
function Find-Holders { Find-Recipients "EmailAddresses -eq $(Quote $Mailbox)" 2 }
# Whether a recipient is the shared mailbox this script makes for -Mailbox.
function Test-SiteMailbox($r) {
  $r -and "$($r.Name)" -eq $MailboxName -and "$($r.RecipientTypeDetails)" -eq "SharedMailbox" -and "$($r.PrimarySmtpAddress)" -eq $Mailbox
}
# Makes that mailbox. If Exchange made it but its answer was lost (Exchange's
# module sends a call again after a timeout, and the second finds the address
# taken by the mailbox the first made), the mailbox that's there counts.
function New-SiteMailbox {
  try { New-Mailbox -Shared -Name $MailboxName -DisplayName $DisplayName -PrimarySmtpAddress $Mailbox | Out-Null } catch {
    $failure = $_
    $holders = @(try { Find-Holders } catch { })
    if ($holders.Count -eq 1 -and (Test-SiteMailbox $holders[0])) { return }
    throw $failure
  }
}
# Where -Mailbox is now, in words, for when taking it off -Owner's mailbox gave
# an error, or the shared mailbox couldn't be made and putting it back on
# -Owner's mailbox gave an error too. Each time Exchange refused, or its answer
# was lost after it may have done it, so it is asked.
function Get-AddressNow {
  try { $holders = @(Find-Holders) } catch {
    return "Where it is now couldn't be looked up ($(Words $_)). Look for it in the Exchange admin center (Recipients). If it's on no mailbox, add it back as an alias of $Owner there, or run this again with -NewAddress."
  }
  if (-not $holders.Count) { return "It's on no mailbox now: add it back as an alias of $Owner in the Exchange admin center, or run this again with -NewAddress." }
  $holder = $holders[0]
  $ownerId = "$($ownerMailbox.ExternalDirectoryObjectId)"
  if ($holders.Count -eq 1 -and (Test-SiteMailbox $holder)) { return "It's on the new shared mailbox, which isn't set up yet: run this again to finish." }
  if ($holders.Count -eq 1 -and $ownerId -and "$($holder.ExternalDirectoryObjectId)" -eq $ownerId) { return "It's still an alias on $Owner's mailbox, as before." }
  "It's on $(($holders | ForEach-Object { "$($_.DisplayName) ($($_.RecipientTypeDetails))" }) -join ' and ') now."
}

# Who has -Mailbox now: "shared" (it's the shared mailbox already), "alias" (an
# alias on -Owner's mailbox, to move) or "new" (nobody's). Stops if it's anyone
# else's, or if it's new while -Owner has another address on its domain, which
# is most likely the one that was meant, unless -NewAddress says it's new.
function Get-AddressState($ownerMailbox) {
  $holders = @(Find-Holders)
  if ($holders.Count -gt 1) { throw "$Mailbox is on more than one recipient. Sort that out, then run this again." }
  $holder = $holders | Select-Object -First 1
  if ($holder) {
    $primary = "$($holder.PrimarySmtpAddress)"
    $type = "$($holder.RecipientTypeDetails)"
    if ($type -eq "SharedMailbox" -and $primary -eq $Mailbox) { return "shared" }
    $ownerId = "$($ownerMailbox.ExternalDirectoryObjectId)"
    if ($ownerId -and "$($holder.ExternalDirectoryObjectId)" -eq $ownerId -and $primary -ne $Mailbox) { return "alias" }
    if ("$($holder.Name)" -eq $MailboxName -and $primary -eq $Mailbox) {
      throw "$Mailbox is the mailbox this script made for the site, but it's a $type now, not a shared mailbox. To make it shared again: Set-Mailbox -Identity $(Quote $Mailbox) -Type Shared. Then run this again."
    }
    throw "$Mailbox belongs to $($holder.DisplayName) ($type). Pick another address, or take it off that $type first. Then run this again."
  }
  # The owner's aliases on that domain: "smtp:" in lower case is an alias,
  # "SMTP:" their main address, which can't be moved.
  $domain = $Mailbox.Split("@")[-1]
  $ownerOnDomain = @($ownerMailbox.EmailAddresses | ForEach-Object { "$_" } | Where-Object { $_.StartsWith("smtp:", [StringComparison]::Ordinal) -and $_ -like "*@$domain" } | ForEach-Object { $_.Substring(5) })
  if ($ownerOnDomain.Count -and -not $NewAddress) {
    throw "$Mailbox isn't anyone's address yet, but $Owner has the alias $($ownerOnDomain -join ', '). To make $Mailbox as a new address and leave those where they are, run this again with -NewAddress. To move one of those into the shared mailbox instead, run this again with -Mailbox set to it."
  }
  "new"
}
# What Exchange lets the app do, as it works it out: every role the app has,
# and with $resource, which of them reach that mailbox (InScope "True"). The
# app always has a role by then, so an empty answer means the check didn't run.
function Get-Roles([string]$resource) {
  $rows = if ($resource) { @(Test-ServicePrincipalAuthorization -Identity $app.appId -Resource $resource) } else { @(Test-ServicePrincipalAuthorization -Identity $app.appId) }
  if (-not $rows.Count) { throw "Exchange didn't say what '$AppName' may do$(if ($resource) { " with $resource" }). Run this again." }
  $rows
}
function Get-Reach([string]$resource) { @(Get-Roles $resource | Where-Object { "$($_.InScope)" -eq "True" }) }
# Rows like those, in words: "Application Mail.Send over 'FootballMGR mailbox only' (CustomRecipientScope)".
function Describe($rows) { ($rows | ForEach-Object { "$($_.RoleName) over '$($_.AllowedResourceScope)' ($($_.ScopeType))" }) -join "; " }
# The app's role assignments in Exchange, which name it by its service
# principal's object id.
function Get-AppAssignments { @(Get-ManagementRoleAssignment | Where-Object { "$($_.RoleAssigneeType)" -eq "ServicePrincipal" -and "$($_.RoleAssigneeName)" -in $assignee }) }
# Whether the management scope called $scopeCalled finds -Mailbox just as this
# script's own scope does. This script's role over such a scope lets the app
# send from -Mailbox and do nothing more: that's what a role assignment made
# under the app's old name does (this script's names come from -AppName).
function Test-SameScope([string]$scopeCalled) {
  [bool]($scopeCalled -and "$((Find { Get-ManagementScope -Identity $scopeCalled }).RecipientFilter)" -eq $filter)
}
# Permissions granted to the app in Microsoft Entra: each one reaches every mailbox.
function Get-EntraGrants {
  @((Retry "The new app registration" { Graph GET "/servicePrincipals/$($sp.id)/appRoleAssignments" } $NotThereYet).value)
}
function Stop-ForEntraGrants($grants) {
  $what = ($grants | Group-Object resourceDisplayName | ForEach-Object { "$($_.Count) for $($_.Name)" }) -join ", "
  throw "'$AppName' has application permissions granted in Microsoft Entra ($what). One given there reaches every mailbox, whatever Exchange allows, so remove them: in https://entra.microsoft.com, Enterprise applications > $AppName > Permissions, and App registrations > $AppName > API permissions. Then run this again."
}

# PowerShell and its Exchange module ------------------------------------------

# Connect-ExchangeOnline -AccessToken needs ExchangeOnlineManagement 3.1.0 or
# later. Microsoft supports 3.10 and later only on PowerShell 7.6 or later, and
# 3.5 to 3.9 on PowerShell 7.4 and 7.5, so on those this uses 3.9.2 at most.
# Windows PowerShell 5.1 runs them all. It's loaded before the sign-ins, so a
# problem here costs no codes.
$exo = @{ Name = "ExchangeOnlineManagement"; MinimumVersion = "3.1.0" }
if ($PSVersionTable.PSEdition -eq "Core") {
  $v = $PSVersionTable.PSVersion
  if ($v.Major -lt 7 -or ($v.Major -eq 7 -and $v.Minor -lt 4)) { throw "This needs PowerShell 7.4 or later (this is $v). Install the current PowerShell 7 from https://aka.ms/powershell, then run this again in it." }
  if ($v.Major -eq 7 -and $v.Minor -lt 6) { $exo.MaximumVersion = "3.9.2" }
}
$fits = @(Get-Module -ListAvailable -Name $exo.Name | Where-Object { $_.Version -ge [version]$exo.MinimumVersion -and (-not $exo.MaximumVersion -or $_.Version -le [version]$exo.MaximumVersion) })
if (-not $fits.Count) {
  Say "Installing the ExchangeOnlineManagement module (for you only)"
  Install-Module @exo -Scope CurrentUser -Force -AllowClobber -ErrorAction Stop
}
Import-Module @exo

# Sign in, twice --------------------------------------------------------------

Say "Two sign-ins, with your admin account: at https://microsoft.com/devicelogin, enter each code below. Each lasts 15 minutes."
$exchangeSignIn = Start-SignIn "Exchange Online" "fb78d390-0c51-40cd-8e17-fdbfab77341b" "https://outlook.office365.com/.default"
$entraSignIn = Start-SignIn "Microsoft Entra" "14d82eec-204b-4c2f-b7e8-296a70dab67e" "https://graph.microsoft.com/Application.ReadWrite.All"

$exchangeToken = Complete-SignIn $exchangeSignIn
$signedIn = Read-Token $exchangeToken
$tenantId = "$($signedIn.tid)"
$admin = if ($signedIn.upn) { "$($signedIn.upn)" } else { "$($signedIn.unique_name)" }
if (-not $tenantId -or -not $admin) { throw (Unreadable "Exchange Online") }

# From here on the script is connected to Exchange Online, and it disconnects
# however it ends: done, stopped by an error, or stopped with Ctrl+C.
$moving = $false    # whether -Mailbox may be off -Owner's mailbox and not on the new one yet, with nothing said
$narrowed = $false  # whether what the app may do changed, which Exchange takes time to apply
$assignedNow = $false  # whether this run made the app's role assignment
try {
  # In Azure Cloud Shell (which sets ACC_CLOUD) the Exchange module signs in
  # its own way and takes no -UserPrincipalName. This script has its own
  # sign-in, so for this run the module is not told it is in Cloud Shell.
  Remove-Item Env:ACC_CLOUD -ErrorAction SilentlyContinue
  Connect-ExchangeOnline -AccessToken $exchangeToken -UserPrincipalName $admin -ShowBanner:$false
  Say "Connected to Exchange Online"

  # Before anything changes ---------------------------------------------------

  # Who has the address now, as their main address or an alias?
  $ownerMailbox = Find { Get-Mailbox -Identity $Owner }
  if (-not $ownerMailbox) { throw "$Owner has no mailbox in this Microsoft 365 organisation. -Owner is the address of the person here who looks after the site's mailbox." }
  $address = Get-AddressState $ownerMailbox
  Say "Checked the address: $(@{ shared = 'it is the shared mailbox already'; alias = "an alias on $Owner's mailbox, to move"; new = 'new' }[$address])"
  if ($address -ne "shared") {
    # The mailbox's Name has to be free, or it can't be made.
    $nameTaken = @(Find-Recipients "Name -eq $(Quote $MailboxName)" 1) | Select-Object -First 1
    if ($nameTaken) {
      throw "Something is already called '$MailboxName': $($nameTaken.DisplayName) ($($nameTaken.PrimarySmtpAddress), $($nameTaken.RecipientTypeDetails)), so the mailbox for $Mailbox can't take that name. If that's the site's mailbox, run this with -Mailbox $($nameTaken.PrimarySmtpAddress) instead. Otherwise rename it (Set-Mailbox -Identity $(Quote "$($nameTaken.PrimarySmtpAddress)") -Name <a new name>), then run this again."
    }
  }

  $graphToken = Complete-SignIn $entraSignIn
  $entraAdmin = Read-Token $graphToken
  if (-not "$($entraAdmin.tid)" -or -not "$($entraAdmin.oid)") { throw (Unreadable "Microsoft Entra") }
  if ("$($entraAdmin.tid)" -ne $tenantId) { throw "The two sign-ins were to different Microsoft 365 organisations. Run this again, and sign in to the same one both times." }
  # The account the Microsoft Entra sign-in was made with, which needn't be
  # the one Exchange was signed in to with.
  $entraName = @("$($entraAdmin.upn)", "$($entraAdmin.unique_name)", "$($entraAdmin.preferred_username)") | Where-Object { $_ } | Select-Object -First 1

  # The app registration, if it's there.
  $apps = @((Graph GET "/applications?`$filter=$([uri]::EscapeDataString("displayName eq $(Quote $AppName)"))&`$select=id,appId,requiredResourceAccess,passwordCredentials,keyCredentials").value)
  if ($apps.Count -gt 1) { throw "More than one app registration is called '$AppName'. Delete or rename the spare one, then run this again." }
  $app = $apps | Select-Object -First 1
  $sp = if ($app) { @((Graph GET "/servicePrincipals?`$filter=$([uri]::EscapeDataString("appId eq $(Quote $app.appId)"))&`$select=id,appId").value) | Select-Object -First 1 }
  # Exchange names the app in a role assignment by its service principal's
  # object id; its own record of the app may answer to others.
  $exoSp = if ($app) { Find { Get-ServicePrincipal -Identity $app.appId } }
  # That record has to be of the service principal the app has in Entra now.
  # One deleted there goes from Exchange by itself, with its role assignments,
  # but not at once, and until then Exchange's check would still pass on it.
  if ("$($exoSp.ObjectId)" -and ("$($exoSp.ObjectId)" -replace "[{}]") -ne "$($sp.id)") {
    throw "Exchange still knows '$AppName' by the service principal $($exoSp.ObjectId), which isn't the app's in Microsoft Entra $(if ($sp) { "(that's $($sp.id))" } else { "(it has none now)" }). Exchange removes such a record by itself, and what it was allowed to do, a while after it's deleted in Entra. Run this again later, or remove it now (Remove-ServicePrincipal -Identity $($exoSp.ObjectId)) and run this again."
  }
  $assignee = @("$($sp.id)", "$($exoSp.ObjectId)", "$($exoSp.Identity)", "$($exoSp.Name)") | Where-Object { $_ } | Select-Object -Unique

  # The role assignment this script makes, if it's there, has to be this app's.
  $assignment = Find { Get-ManagementRoleAssignment -Identity $AssignmentName }
  if ($assignment -and "$($assignment.RoleAssigneeName)" -notin $assignee) {
    if (-not $app) {
      throw "There's no app registration called '$AppName', but Exchange lets an app send under the name '$AssignmentName' (the app whose service principal is $($assignment.RoleAssigneeName)). If the app registration was renamed, run this again with -AppName set to its name now."
    }
    throw "The role assignment '$AssignmentName' belongs to another app (the one whose service principal is $($assignment.RoleAssigneeName)), not to '$AppName'. Run this with that app's -AppName, or remove the assignment (Remove-ManagementRoleAssignment -Identity $(Quote $AssignmentName)), then run this again."
  }

  # The scope this script makes, if it's there: pointing it at another address
  # would move every role over it, so only this app's may use it.
  $filter = "EmailAddresses -eq $(Quote "smtp:$Mailbox")"
  $scope = Find { Get-ManagementScope -Identity $ScopeName }
  if ($scope -and "$($scope.RecipientFilter)" -ne $filter) {
    $others = @(Get-ManagementRoleAssignment -RecipientWriteScope CustomRecipientScope | Where-Object { "$($_.CustomResourceScope)" -eq $ScopeName -and "$($_.RoleAssigneeName)" -notin $assignee })
    if ($others.Count) {
      throw "The management scope '$ScopeName' holds another address ($($scope.RecipientFilter)), and it's used by $(($others | ForEach-Object { "'$($_.Name)'" }) -join ', '), which don't belong to '$AppName'. Pointing it at $Mailbox would move their permission too. Run this with that app's -AppName, or with -Mailbox set to the address the scope holds."
    }
  }

  # Any other role assignment the app has in Exchange lets it do more than send
  # from its mailbox, which step 3's check would stop on after the changes.
  # (That check asks Exchange itself, so it also finds what this can't.) One
  # that does just what this script's does, under another name, isn't more:
  # the app's, from before its app registration was renamed, say. Step 3 says
  # it can go once this script's own is in place, and not before, as the site
  # sends with it until then.
  if ($assignee) {
    $extraAssignments = @(Get-AppAssignments | Where-Object { "$($_.Name)" -ne $AssignmentName -and "$($_.Enabled)" -eq "True" -and -not ("$($_.Role)" -eq $Role -and (Test-SameScope "$($_.CustomResourceScope)")) -and -not ($PlansAddress -and "$($_.Role)" -eq $ReadRole -and ((Test-PlansScope "$($_.CustomResourceScope)") -or ("$($_.Name)" -eq $ReadAssignmentName -and (Test-SameScope "$($_.CustomResourceScope)")))) })
    if ($extraAssignments.Count) {
      $what = ($extraAssignments | ForEach-Object { "'$($_.Name)' ($($_.Role) over '$(if ("$($_.CustomResourceScope)") { $_.CustomResourceScope } else { $_.RecipientWriteScope })')" }) -join ', '
      throw "Exchange lets '$AppName' do more than send from its mailbox, with the role assignment$(if ($extraAssignments.Count -gt 1) { 's' }) $what. Remove $(if ($extraAssignments.Count -gt 1) { 'them' } else { 'it' }) (Remove-ManagementRoleAssignment), not '$AssignmentName', which is the one it needs. Nothing has changed. Then run this again."
    }
  }

  # 1. The app registration ----------------------------------------------------

  if ($app) {
    Say "The app registration '$AppName' is there already. Whoever owns it, or has one of its credentials, can send as $Mailbox once this is done, so check these are as they should be:"
    $owners = @((Graph GET "/applications/$($app.id)/owners?`$select=id,displayName,userPrincipalName").value)
    $federated = @((Graph GET "/applications/$($app.id)/federatedIdentityCredentials").value)
    $ends = { param($c) "$(if ($c.displayName) { "'$($c.displayName)', " })ends $(([datetime]$c.endDateTime).ToString('d MMM yyyy'))" }
    # Graph gives a user's name only to a sign-in that may read users, which
    # this one may not, so an owner can come back as only an id.
    $ownerName = { param($o)
      if ($o.userPrincipalName) { "$($o.userPrincipalName)" }
      elseif ($o.displayName) { "$($o.displayName)" }
      elseif ("$($o.id)" -eq "$($entraAdmin.oid)") { if ($entraName) { "you ($entraName)" } else { "you (your Microsoft Entra sign-in)" } }
      else { "the account with object ID $($o.id)" }
    }
    Write-Host "   Owners: $(if ($owners.Count) { ($owners | ForEach-Object { & $ownerName $_ }) -join ', ' } else { 'none' })"
    Write-Host "   Client secrets: $(if (@($app.passwordCredentials).Count) { (@($app.passwordCredentials) | ForEach-Object { & $ends $_ }) -join '; ' } else { 'none' })"
    Write-Host "   Certificates: $(if (@($app.keyCredentials).Count) { (@($app.keyCredentials) | ForEach-Object { & $ends $_ }) -join '; ' } else { 'none' })"
    Write-Host "   Federated credentials: $(if ($federated.Count) { ($federated | ForEach-Object { "'$($_.name)' ($($_.issuer))" }) -join '; ' } else { 'none' })"
    $strangers = @($owners | Where-Object { "$($_.id)" -ne "$($entraAdmin.oid)" })
    if ($strangers.Count) { Write-Warning "'$AppName' is owned by someone other than you ($(($strangers | ForEach-Object { & $ownerName $_ }) -join ', ')). An owner can add secrets to it, and so send as ${Mailbox}: if they shouldn't, remove them under App registrations > $AppName > Owners." }
  } else {
    Say "Making the app registration '$AppName'"
    $app = Graph POST "/applications" @{
      displayName = $AppName
      signInAudience = "AzureADMyOrg"
      notes = "FootballMGR's website server. It sends email from $Mailbox only, through Exchange Online RBAC for Applications, so it needs no API permissions here: don't add any."
    }
  }
  if (-not $sp) {
    # A new app takes a while to reach the rest of Entra; once it has, the
    # service principal is made, or found if an earlier try made it.
    $sp = Retry "The new app registration" {
      $found = @((Graph GET "/servicePrincipals?`$filter=$([uri]::EscapeDataString("appId eq $(Quote $app.appId)"))&`$select=id,appId").value) | Select-Object -First 1
      if ($found) { $found } else { Graph POST "/servicePrincipals" @{ appId = $app.appId } }
    } "$NotThereYet|already (exists|in use)|MultipleObjectsWithSameKeyValue|409"
    $assignee = @("$($sp.id)")
  }

  # A permission given in Entra reaches every mailbox, past the scope in step 3,
  # and Exchange's check in step 3 can't see it. So it stops the script here,
  # before anything is done in Exchange.
  $granted = Get-EntraGrants
  if ($granted.Count) { Stop-ForEntraGrants $granted }
  $requested = @($app.requiredResourceAccess | ForEach-Object { $_.resourceAccess } | Where-Object { "$($_.type)" -eq "Role" })
  if ($requested.Count) {
    Write-Warning "'$AppName' asks for application permissions in Microsoft Entra, though none is granted. Remove them (App registrations > $AppName > API permissions), so no one grants one by mistake: one granted there would reach every mailbox."
  }

  # 2. The shared mailbox ------------------------------------------------------

  if ($address -eq "shared") {
    Say "The shared mailbox $Mailbox is there already"
  } else {
    if ($address -eq "alias") {
      Say "Moving $Mailbox off $($ownerMailbox.PrimarySmtpAddress), where it's an alias"
      $stored = @($ownerMailbox.EmailAddresses | ForEach-Object { "$_" } | Where-Object { $_ -ieq "smtp:$Mailbox" })
      # Set before the call: Exchange may take the address off even if this
      # script is stopped (Ctrl+C) before Exchange answers.
      $moving = $true
      try { Set-Mailbox -Identity $Owner -EmailAddresses @{ remove = $stored } } catch {
        # Exchange refused (a mailbox synced from on-premises, say), or its
        # answer was lost, perhaps after it took the address off. Not a stop: a
        # catch doesn't run on Ctrl+C. So Exchange is asked where the address is
        # now, and $moving stays set until it has answered, in case of a stop.
        $failure = "Taking $Mailbox off $Owner's mailbox gave an error ($(Words $_)). $(Get-AddressNow)"
        $moving = $false
        throw $failure
      }
    }
    Say "Making the shared mailbox $Mailbox ('$DisplayName')"
    try {
      # Just after it comes off the alias, the address can take a minute to come free.
      Retry "The address $Mailbox" { New-SiteMailbox } "(?i)smtp:$([regex]::Escape($Mailbox))"
      $moving = $false
    } catch {
      if ($moving) {
        $failure = $_
        Write-Warning "The shared mailbox couldn't be made, so $Mailbox is going back on $Owner's mailbox."
        try { Set-Mailbox -Identity $Owner -EmailAddresses @{ add = $stored } } catch {
          # As when taking it off: Exchange is asked where the address is now
          # while $moving is still set, in case of a stop.
          $message = "The shared mailbox couldn't be made ($(Words $failure)), and putting $Mailbox back on $Owner's mailbox gave an error too ($(Words $_)). $(Get-AddressNow)"
          $moving = $false
          throw $message
        }
        $moving = $false
      }
      throw
    }
  }
  $mailboxNow = Retry "The shared mailbox" { Get-Mailbox -Identity $Mailbox } "couldn't be found"

  if ("$($mailboxNow.AccountDisabled)" -ne "True") {
    Say "Blocking sign-in to $Mailbox's own account: no one signs in to a shared mailbox, they open it from their own"
    Retry "The shared mailbox's account" { Set-Mailbox -Identity $Mailbox -AccountDisabled $true }
  }
  if ("$($mailboxNow.DisplayName)" -cne $DisplayName) {
    if ($PSBoundParameters.ContainsKey("DisplayName")) {
      Say "Renaming $Mailbox from '$($mailboxNow.DisplayName)' to '$DisplayName', the name its emails come from"
      Set-Mailbox -Identity $Mailbox -DisplayName $DisplayName
    } else {
      Say "The site's emails come from the name '$($mailboxNow.DisplayName)'. To change it, run this again with -DisplayName."
    }
  }

  $full = @(Find { Get-MailboxPermission -Identity $Mailbox -User $Owner } | Where-Object { "$($_.Deny)" -ne "True" -and "$($_.AccessRights)" -match "FullAccess" })
  if (-not $full.Count) {
    Say "Giving $Owner full access to $Mailbox (it appears in their Outlook)"
    Add-MailboxPermission -Identity $Mailbox -User $Owner -AccessRights FullAccess -InheritanceType All -AutoMapping $true | Out-Null
  }
  $sendAs = @(Find { Get-RecipientPermission -Identity $Mailbox -Trustee $Owner } | Where-Object { "$($_.AccessControlType)" -ne "Deny" -and "$($_.AccessRights)" -match "SendAs" })
  if (-not $sendAs.Count) {
    Say "Letting $Owner send as $Mailbox"
    Add-RecipientPermission -Identity $Mailbox -Trustee $Owner -AccessRights SendAs -Confirm:$false | Out-Null
  }
  # Anyone else who can open the mailbox or send as it, from an earlier -Owner, say.
  $me = @($Owner, "$($ownerMailbox.UserPrincipalName)", "$($ownerMailbox.PrimarySmtpAddress)") | Where-Object { $_ }
  $system = '^(NT AUTHORITY\\|S-1-5-)'
  $alsoFull = @(Get-MailboxPermission -Identity $Mailbox | Where-Object { "$($_.IsInherited)" -ne "True" -and "$($_.Deny)" -ne "True" -and "$($_.AccessRights)" -match "FullAccess" -and "$($_.User)" -notmatch $system -and "$($_.User)" -notin $me } | ForEach-Object { "$($_.User)" })
  $alsoSendAs = @(Get-RecipientPermission -Identity $Mailbox | Where-Object { "$($_.AccessControlType)" -ne "Deny" -and "$($_.AccessRights)" -match "SendAs" -and "$($_.Trustee)" -notmatch $system -and "$($_.Trustee)" -notin $me } | ForEach-Object { "$($_.Trustee)" })
  if ($alsoFull.Count -or $alsoSendAs.Count) {
    Say "Others can use $Mailbox too. If they shouldn't, take it away in the Exchange admin center (Recipients > Mailboxes > $Mailbox > Delegation):"
    if ($alsoFull.Count) { Write-Host "   Full access: $($alsoFull -join ', ')" }
    if ($alsoSendAs.Count) { Write-Host "   Send as: $($alsoSendAs -join ', ')" }
  }

  # 3. The app may send from that mailbox, and do nothing else -----------------

  if (-not (Find { Get-ServicePrincipal -Identity $app.appId })) {
    Say "Telling Exchange about '$AppName'"
    # Exchange learns of an app registration from Entra, which can take a few minutes.
    Retry "'$AppName', for Exchange," { New-ServicePrincipal -AppId $app.appId -ObjectId $sp.id -DisplayName $AppName | Out-Null }
  }
  # The mailbox by its address, which only one recipient can have at a time.
  # Written as Exchange keeps it, so a second run finds it unchanged.
  if (-not $scope) {
    Say "Making the management scope '$ScopeName'"
    New-ManagementScope -Name $ScopeName -RecipientRestrictionFilter $filter | Out-Null
  } elseif ("$($scope.RecipientFilter)" -ne $filter) {
    Say "Pointing the management scope '$ScopeName' at $Mailbox (it held: $($scope.RecipientFilter)). Once Exchange applies this, the site can send only from ${Mailbox}: set M365_MAILBOX to it in Render."
    Set-ManagementScope -Identity $ScopeName -RecipientRestrictionFilter $filter
    $narrowed = $true
  }
  # The script's role assignment, as it would make it: if it's there but
  # different (another role, scope, or switched off), it's made again.
  if ($assignment) {
    $wrong = @()
    if ("$($assignment.Role)" -ne $Role) { $wrong += "its role is $($assignment.Role)" }
    if ("$($assignment.CustomResourceScope)" -ne $ScopeName) { $wrong += "its scope is '$($assignment.CustomResourceScope)'" }
    if ("$($assignment.Enabled)" -ne "True") { $wrong += "it's switched off" }
    if ($wrong.Count) {
      Say "Making the role assignment '$AssignmentName' again, as $($wrong -join ', ')"
      Remove-ManagementRoleAssignment -Identity $AssignmentName -Confirm:$false
      $assignment = $null
      $narrowed = $true
    }
  }
  if (-not $assignment) {
    Say "Letting '$AppName' send from $Mailbox"
    New-ManagementRoleAssignment -Name $AssignmentName -Role $Role -App $app.appId -CustomResourceScope $ScopeName | Out-Null
    $assignedNow = $true
  }
  # Session plans by email: a shared mailbox of its own for the plans address,
  # and the app let read that one mailbox. (An earlier version of this script
  # made the address an alias of -Mailbox and let the app read -Mailbox: both
  # are undone here.)
  $plansOwn = $PlansAddress -and $PlansAddress -ne $Mailbox
  $readScope = if ($plansOwn) { $PlansScopeName } else { $ScopeName }
  if ($plansOwn) {
    $plansHolders = @(Find-Recipients "EmailAddresses -eq $(Quote $PlansAddress)" 2)
    if ($plansHolders.Count -gt 1) { throw "$PlansAddress is on more than one recipient. Sort that out, then run this again." }
    $plansHolder = $plansHolders | Select-Object -First 1
    $isPlansMailbox = $plansHolder -and "$($plansHolder.RecipientTypeDetails)" -eq "SharedMailbox" -and "$($plansHolder.PrimarySmtpAddress)" -eq $PlansAddress
    if ($plansHolder -and -not $isPlansMailbox) {
      if ("$($plansHolder.PrimarySmtpAddress)" -ne $Mailbox) { throw "$PlansAddress belongs to $($plansHolder.DisplayName) ($($plansHolder.RecipientTypeDetails)). Pick another address for -PlansAddress, or take it off there first. Then run this again." }
      Say "Taking $PlansAddress off $Mailbox, where it was an alias, to give it a mailbox of its own"
      Set-Mailbox -Identity $Mailbox -EmailAddresses @{ remove = "smtp:$PlansAddress" }
    }
    if (-not $isPlansMailbox) {
      Say "Making the shared mailbox $PlansAddress"
      # An address just taken off another mailbox can take a while to be free.
      Retry "The address $PlansAddress" { New-Mailbox -Shared -Name $PlansMailboxName -DisplayName "$DisplayName session plans" -PrimarySmtpAddress $PlansAddress | Out-Null } "already|in use|proxy address|being used"
    }
    $plansNow = Retry "The plans mailbox" { Get-Mailbox -Identity $PlansAddress } "couldn't be found"
    if ("$($plansNow.AccountDisabled)" -ne "True") {
      Say "Blocking sign-in to $PlansAddress's own account"
      Retry "The plans mailbox's account" { Set-Mailbox -Identity $PlansAddress -AccountDisabled $true }
    }
    $plansFull = @(Find { Get-MailboxPermission -Identity $PlansAddress -User $Owner } | Where-Object { "$($_.Deny)" -ne "True" -and "$($_.AccessRights)" -match "FullAccess" })
    if (-not $plansFull.Count) {
      Say "Giving $Owner full access to $PlansAddress (it appears in their Outlook)"
      Add-MailboxPermission -Identity $PlansAddress -User $Owner -AccessRights FullAccess -InheritanceType All -AutoMapping $true | Out-Null
    }
    $plansScope = Find { Get-ManagementScope -Identity $PlansScopeName }
    if (-not $plansScope) {
      Say "Making the management scope '$PlansScopeName'"
      New-ManagementScope -Name $PlansScopeName -RecipientRestrictionFilter $plansFilter | Out-Null
    } elseif ("$($plansScope.RecipientFilter)" -ne $plansFilter) {
      Say "Pointing the management scope '$PlansScopeName' at $PlansAddress (it held: $($plansScope.RecipientFilter))"
      Set-ManagementScope -Identity $PlansScopeName -RecipientRestrictionFilter $plansFilter
      $narrowed = $true
    }
  }
  if ($PlansAddress) {
    $reads = Find { Get-ManagementRoleAssignment -Identity $ReadAssignmentName }
    if ($reads -and ("$($reads.Role)" -ne $ReadRole -or "$($reads.CustomResourceScope)" -ne $readScope -or "$($reads.Enabled)" -ne "True")) {
      Say "Making the role assignment '$ReadAssignmentName' again, over '$readScope'$(if ($plansOwn -and "$($reads.CustomResourceScope)" -eq $ScopeName) { ": the app no longer reads $Mailbox" })"
      Remove-ManagementRoleAssignment -Identity $ReadAssignmentName -Confirm:$false
      $reads = $null
      $narrowed = $true
    }
    if (-not $reads) {
      Say "Letting '$AppName' read mail in $PlansAddress"
      New-ManagementRoleAssignment -Name $ReadAssignmentName -Role $ReadRole -App $app.appId -CustomResourceScope $readScope | Out-Null
    }
  }

  # Check with Exchange (which answers at once, while the running app sees a
  # change only after a while) that the app may send from $Mailbox, and that
  # this is all it may do.
  $all = @(Get-Roles)
  $extra = @($all | Where-Object { "$($_.RoleName)" -ne $Role -or "$($_.AllowedResourceScope)" -ne $ScopeName })
  # This script's role over another scope that finds just $Mailbox (another
  # role assignment doing what '$AssignmentName' does) lets it do no more.
  $alike = @($extra | Where-Object { "$($_.RoleName)" -eq $Role -and (Test-SameScope "$($_.AllowedResourceScope)") })
  $extra = @($extra | Where-Object { -not ("$($_.RoleName)" -eq $Role -and (Test-SameScope "$($_.AllowedResourceScope)")) })
  # With -PlansAddress, reading the plans mailbox is meant.
  if ($PlansAddress) { $extra = @($extra | Where-Object { -not ("$($_.RoleName)" -eq $ReadRole -and (Test-PlansScope "$($_.AllowedResourceScope)")) }) }
  if ($extra.Count) {
    $names = @(Get-AppAssignments | Where-Object { "$($_.Name)" -ne $AssignmentName } | ForEach-Object { "'$($_.Name)'" })
    throw "Exchange lets '$AppName' do more than send from ${Mailbox}: $(Describe $extra). Remove $(if ($names.Count) { "the role assignment$(if ($names.Count -gt 1) { 's' }) $($names -join ', ')" } else { 'those role assignments' }) (Remove-ManagementRoleAssignment), not '$AssignmentName', which is the one it needs. Then run this again."
  }
  $here = @(Get-Reach $Mailbox)
  if (-not $here.Count) { throw "Exchange doesn't let '$AppName' send from $Mailbox, though it has '$AssignmentName' ($(Describe $all)). Run this again; if it says so again, look at what the scope '$ScopeName' finds: Get-Recipient -RecipientPreviewFilter $(Quote $filter)" }
  $there = @(Get-Reach $Owner)
  if ($there.Count) { throw "'$AppName' can reach $Owner's mailbox ($(Describe $there)). It should reach $Mailbox only: look at what the scope '$ScopeName' finds (Get-Recipient -RecipientPreviewFilter $(Quote $filter)), then run this again." }
  # And nothing granted to it in Entra since step 1, which Exchange can't see.
  $granted = Get-EntraGrants
  if ($granted.Count) { Stop-ForEntraGrants $granted }
  if ($PlansAddress) {
    $plansReach = @(Get-Reach $PlansAddress | Where-Object { "$($_.RoleName)" -eq $ReadRole })
    if (-not $plansReach.Count) { throw "Exchange doesn't let '$AppName' read $PlansAddress, though it has '$ReadAssignmentName' ($(Describe $all)). Run this again; if it says so again, look at what the scope '$readScope' finds: Get-Recipient -RecipientPreviewFilter $(Quote $plansFilter)" }
    $readsSite = @($here | Where-Object { "$($_.RoleName)" -eq $ReadRole })
    if ($plansOwn -and $readsSite.Count) { throw "'$AppName' can still read $Mailbox ($(Describe $readsSite)). It should read $PlansAddress only. Run this again." }
  }
  Say "Checked: '$AppName' may send from $Mailbox$(if ($PlansAddress) { ", read mail in $PlansAddress," }) and do nothing else, and can't reach $Owner's mailbox"
  if ($alike.Count) {
    # The running site may be sending with those until Exchange applies
    # '$AssignmentName' to it, so they're named, not removed. A scope is named
    # too if nothing else uses it.
    $scopes = @($alike | ForEach-Object { "$($_.AllowedResourceScope)" } | Select-Object -Unique)
    # Which assignments those are, and whether anything else uses their scopes,
    # only say how to remove them. Everything is made and checked by now, so a
    # failed lookup leaves that out rather than end the run.
    $spare = @(); $spareNames = @(); $removes = @(); $failed = $null
    try {
      $spare = @(Get-AppAssignments | Where-Object { "$($_.Name)" -ne $AssignmentName -and "$($_.Role)" -eq $Role -and "$($_.Enabled)" -eq "True" -and "$($_.CustomResourceScope)" -in $scopes })
      $spareNames = @($spare | ForEach-Object { "$($_.Name)" })
      $inUse = @(Get-ManagementRoleAssignment -RecipientWriteScope CustomRecipientScope | Where-Object { "$($_.CustomResourceScope)" -in $scopes -and "$($_.Name)" -notin $spareNames } | ForEach-Object { "$($_.CustomResourceScope)" })
      $removes = @($spareNames | ForEach-Object { "Remove-ManagementRoleAssignment -Identity $(Quote $_)" }) + @($scopes | Where-Object { $_ -notin $inUse } | ForEach-Object { "Remove-ManagementScope -Identity $(Quote $_)" })
    } catch { $failed = Words $_ }
    # How many: those found, or else Exchange's rows (one per role assignment).
    $count = if ($spare.Count) { $spare.Count } else { $alike.Count }
    $they = if ($count -gt 1) { "they" } else { "it" }
    $them = if ($count -gt 1) { "them" } else { "it" }
    $how = if ($null -ne $failed) { " $(if ($spare.Count) { "How to remove $them" } elseif ($count -gt 1) { 'Which ones those are, and how to remove them,' } else { 'Which one that is, and how to remove it,' }) couldn't be looked up ($failed): run this again later to see." } elseif ($removes.Count) { " Then, in Exchange Online PowerShell: $($removes -join '; ')" } else { "" }
    Write-Warning "'$AppName' can also send from $Mailbox with $(if ($spare.Count) { "the role assignment$(if ($spare.Count -gt 1) { 's' }) $(($spareNames | ForEach-Object { "'$_'" }) -join ', ')" } elseif ($count -gt 1) { 'other role assignments' } else { 'another role assignment' }) over $(($scopes | ForEach-Object { "'$_'" }) -join ', ') (from before it was called '$AppName', say). '$AssignmentName' does the same, so $they can go once Exchange has applied '$AssignmentName' to the running site: up to two hours after it was made$(if ($assignedNow) { ', which was just now' }). Until then the site may be sending with $them.$how"
  }
  if ($narrowed) {
    Write-Warning "What '$AppName' may do changed just now. Exchange takes up to two hours to apply that to the running site, which until then may still do what it could before."
  }
} finally {
  if ($moving) {
    # Stopped (Ctrl+C, say) while moving the address. Exchange isn't told to
    # stop, and may still finish the step it was on, so where the address ends
    # up isn't known yet, and Exchange isn't asked: its answer could take as
    # long as the step it was stopped on, and a second Ctrl+C can't cut this
    # part short. A run started later finds the address wherever it is then:
    # with -NewAddress, also when it's off -Owner's mailbox while -Owner has
    # another address on its domain (-NewAddress counts only then). If that
    # run can't make the mailbox either, nothing puts the address back.
    [Console]::Error.WriteLine("Stopped while moving $Mailbox off $Owner's mailbox. Exchange may still finish the step it was on, and mail to $Mailbox may not arrive until this script has finished. In a few minutes, run it again with -NewAddress added (by then $Mailbox may be off $Owner's mailbox): it finds $Mailbox wherever it is then, and carries on from there. If that run says the address is new and then can't make the shared mailbox, no mailbox has $Mailbox, and mail to it doesn't arrive until you add it back as an alias of $Owner in the Exchange admin center.")
  }
  try { Disconnect-ExchangeOnline -Confirm:$false -ErrorAction SilentlyContinue | Out-Null } catch { }
}

# 4. Render's settings ------------------------------------------------------------

Write-Host ""
$sites = if ($AppName -eq "FootballMGR server") { "on the live site and on the development site" } else { "on the site '$AppName' is for" }
Write-Host "Done. In Render, under Environment, $sites, add:" -ForegroundColor Green
Write-Host "  M365_TENANT_ID = $tenantId"
Write-Host "  M365_CLIENT_ID = $($app.appId)"
Write-Host "  M365_MAILBOX   = $Mailbox"
if ($PlansAddress) { Write-Host "  PLANS_INBOX_ADDRESS = $PlansAddress" }
Write-Host "  M365_CLIENT_SECRET: make one now in https://entra.microsoft.com, at Applications >"
Write-Host "    App registrations > $AppName > Certificates & secrets > New client secret."
Write-Host "    Copy its Value (it's shown once) straight into Render."
Write-Host "Exchange takes 30 minutes to 2 hours to apply a change to what the app may do: the"
Write-Host "first email can wait that long after the first run."
