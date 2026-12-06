<#
.SYNOPSIS
  Sets up FootballMGR's email in Microsoft 365, once (README, "Email from Microsoft 365").

.DESCRIPTION
  Run it as a Microsoft 365 admin (a Global Administrator, or an Application
  Administrator who is also an Exchange Administrator). It:

   1. Makes the app registration "FootballMGR server" in Microsoft Entra: the
      website server's own identity. It gets no permissions in Entra.
   2. Makes the shared mailbox the site sends from (a shared mailbox needs no
      licence). If the address is an alias on -Owner's mailbox, it's moved off
      there first. -Owner gets full access and Send As, so the mailbox shows in
      their Outlook and they can send from it.
   3. Lets the app send mail from that one mailbox and no other: Exchange Online
      RBAC for Applications, the "Application Mail.Send" role over a management
      scope that holds just that mailbox. Then checks that the app can send from
      the mailbox and can't from -Owner's.
   4. Prints the settings for Render.

  It makes no client secret: make that in the Microsoft Entra admin center and
  paste it straight into Render, as step 4 says, so it's never anywhere else.

  Safe to run again: each step looks first, and changes only what isn't right.

.EXAMPLE
  ./setup-mail.ps1 -Mailbox hello@footballmgr.au -Owner you@example.com

.EXAMPLE
  ./setup-mail.ps1 -Mailbox hello@footballmgr.au -Owner you@example.com -DeviceCode

  Signs in with a code typed at https://microsoft.com/devicelogin, on any device.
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
  [switch]$DeviceCode,
  # For the script itself: do step 1 alone, and write what it made to this file.
  [string]$AppOnlyTo
)
$ErrorActionPreference = "Stop"
$MailboxName = "FootballMGR mailbox"
$ScopeName = "FootballMGR mailbox only"
$AssignmentName = "FootballMGR server sends from its mailbox"

function Say([string]$text) { Write-Host "-> $text" -ForegroundColor Cyan }
# What a Get- cmdlet finds, or nothing: some Exchange Online cmdlets stop the
# script for "not found", whatever -ErrorAction says.
function Find([scriptblock]$get) { try { & $get } catch { $null } }

# 1. The app registration ------------------------------------------------------
# In a PowerShell of its own, run by the rest of the script: the Microsoft Graph
# and Exchange Online modules can clash when they're loaded in the same one.

if ($AppOnlyTo) {
  Say "Signing in to Microsoft Entra (as 'Microsoft Graph Command Line Tools', asking for Application.ReadWrite.All)"
  $graph = @{ Scopes = "Application.ReadWrite.All"; NoWelcome = $true }
  if ($DeviceCode) { $graph.UseDeviceCode = $true }
  Connect-MgGraph @graph
  $tenantId = (Get-MgContext).TenantId

  $apps = @(Get-MgApplication -Filter "displayName eq '$AppName'")
  if ($apps.Count -gt 1) { throw "More than one app registration is called '$AppName'. Delete or rename the spare one, then run this again." }
  $app = $apps | Select-Object -First 1
  if ($app) {
    Say "The app registration '$AppName' is there already"
  } else {
    Say "Making the app registration '$AppName'"
    $app = New-MgApplication -DisplayName $AppName -SignInAudience AzureADMyOrg `
      -Notes "FootballMGR's website server. It sends email from $Mailbox only, through Exchange Online RBAC for Applications, so it needs no API permissions here: don't add any."
  }
  $sp = Get-MgServicePrincipal -Filter "appId eq '$($app.AppId)'"
  if (-not $sp) { $sp = New-MgServicePrincipal -AppId $app.AppId }

  # A permission given in Entra reaches every mailbox, past the scope in step 3.
  $granted = @(Get-MgServicePrincipalAppRoleAssignment -ServicePrincipalId $sp.Id)
  if ($granted.Count -or @($app.RequiredResourceAccess).Count) {
    Write-Warning "'$AppName' has API permissions in Microsoft Entra. Remove them (App registrations > $AppName > API permissions): one given there reaches every mailbox, whatever step 3 allows."
  }
  Disconnect-MgGraph | Out-Null
  @{ TenantId = $tenantId; AppId = $app.AppId; ServicePrincipalId = $sp.Id } | ConvertTo-Json | Set-Content -Path $AppOnlyTo
  return
}

foreach ($module in "Microsoft.Graph.Authentication", "Microsoft.Graph.Applications", "ExchangeOnlineManagement") {
  if (-not (Get-Module -ListAvailable -Name $module)) {
    Say "Installing the $module module (for you only)"
    Install-Module $module -Scope CurrentUser -Force -AllowClobber
  }
}

$made = [IO.Path]::GetTempFileName()
$step1 = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $PSCommandPath, "-Mailbox", $Mailbox, "-Owner", $Owner, "-AppName", $AppName, "-AppOnlyTo", $made)
if ($DeviceCode) { $step1 += "-DeviceCode" }
& (Get-Process -Id $PID).Path @step1
if ($LASTEXITCODE) { throw "Step 1, the app registration, didn't finish: see above." }
$entra = Get-Content -Path $made -Raw | ConvertFrom-Json
Remove-Item -Path $made
$tenantId = $entra.TenantId
$app = [pscustomobject]@{ AppId = $entra.AppId }
$sp = [pscustomobject]@{ Id = $entra.ServicePrincipalId }

# 2. The shared mailbox --------------------------------------------------------

Say "Signing in to Exchange Online"
$exchange = @{ ShowBanner = $false }
if ($DeviceCode) { $exchange.Device = $true }
Connect-ExchangeOnline @exchange

$ownerMailbox = Get-Mailbox -Identity $Owner
# Whoever has the address now, as their main address or an alias.
$holders = @(Get-Recipient -Filter "PrimarySmtpAddress -eq '$Mailbox'" -ResultSize 2)
if ($holders.Count -gt 1) { throw "$Mailbox is on more than one recipient. Sort that out, then run this again." }
$holder = $holders | Select-Object -First 1

if ($holder -and $holder.RecipientTypeDetails -eq "SharedMailbox" -and $holder.PrimarySmtpAddress -eq $Mailbox) {
  Say "The shared mailbox $Mailbox is there already"
} else {
  if ($holder) {
    $aliasOnOwner = $holder.ExternalDirectoryObjectId -eq $ownerMailbox.ExternalDirectoryObjectId -and $holder.PrimarySmtpAddress -ne $Mailbox
    if (-not $aliasOnOwner) {
      throw "$Mailbox belongs to $($holder.DisplayName) ($($holder.RecipientTypeDetails)). Free it or pick another address, then run this again."
    }
    Say "Moving $Mailbox off $($ownerMailbox.PrimarySmtpAddress), where it's an alias"
    Set-Mailbox -Identity $ownerMailbox.Identity -EmailAddresses @{ remove = "smtp:$Mailbox" }
  }
  Say "Making the shared mailbox $Mailbox ('$DisplayName')"
  # Just after it comes off the alias, the address can take a minute to come free.
  for ($try = 1; $true; $try++) {
    try {
      New-Mailbox -Shared -Name $MailboxName -DisplayName $DisplayName -PrimarySmtpAddress $Mailbox | Out-Null
      break
    } catch {
      if ($try -ge 12 -or $_.Exception.Message -notmatch "proxy address") { throw }
      Start-Sleep -Seconds 10
    }
  }
}
$shared = Get-Mailbox -Identity $Mailbox

$full = @(Find { Get-MailboxPermission -Identity $Mailbox -User $Owner } | Where-Object { -not $_.Deny -and "$($_.AccessRights)" -match "FullAccess" })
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
  New-ServicePrincipal -AppId $app.AppId -ObjectId $sp.Id -DisplayName $AppName | Out-Null
}
# The mailbox by its directory id, which never changes.
$filter = "ExternalDirectoryObjectId -eq '$($shared.ExternalDirectoryObjectId)'"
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

$here = @(Test-ServicePrincipalAuthorization -Identity $app.AppId -Resource $Mailbox | Where-Object { $_.RoleName -eq "Application Mail.Send" -and $_.InScope })
$there = @(Test-ServicePrincipalAuthorization -Identity $app.AppId -Resource $Owner | Where-Object { $_.InScope })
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
