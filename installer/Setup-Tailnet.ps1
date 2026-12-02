param([switch]$SkipFirewall)
$ErrorActionPreference = 'Stop'

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $elevatedArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$PSCommandPath`"")
  if ($SkipFirewall) { $elevatedArgs += '-SkipFirewall' }
  Start-Process powershell.exe -Verb RunAs -ArgumentList $elevatedArgs | Out-Null
  exit
}

$tailscaleCommand = Get-Command tailscale.exe -ErrorAction SilentlyContinue
$tailscale = if ($tailscaleCommand) { $tailscaleCommand.Source } else { $null }
if (-not $tailscale) {
  $candidate = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
  if (Test-Path $candidate) { $tailscale = $candidate }
}
if (-not $tailscale) { throw 'Tailscale is not installed. Install it from tailscale.com/download, sign in on this PC and the iPhone, then run this script again.' }

$statusText = & $tailscale status --json 2>&1
if ($LASTEXITCODE -ne 0) { throw 'Tailscale is not signed in or is not running. Open Tailscale, sign in, and try again.' }
try { $status = ($statusText -join "`n") | ConvertFrom-Json } catch { throw 'Tailscale did not return a valid status. Open its app and check that the PC is connected.' }
if ($status.BackendState -ne 'Running' -or -not $status.Self.DNSName) { throw 'Tailscale is not connected yet. Sign in and approve the Windows VPN profile first.' }
$tailnetHost = ([string]$status.Self.DNSName).TrimEnd('.')

$existingServe = (& $tailscale serve status --json 2>&1 | Out-String)
$existingFunnel = (& $tailscale funnel status --json 2>&1 | Out-String)
$existing = "$existingServe`n$existingFunnel"
$servePort = $null
foreach ($candidate in @(8443,9443,10443,11443,12443,13443,14443,15443,16443,17443,18443,19443,20443)) {
  if ($existing -notmatch "(^|[^0-9])$candidate([^0-9]|$)") { $servePort = $candidate; break }
}
if (-not $servePort) { throw 'No free private HTTPS port was found for PC Anywhere. Close an unused Tailscale Serve route and run Finish Remote Setup again.' }

$addedFirewall = $false
try {
  if (-not $SkipFirewall) {
    $rule = Get-NetFirewallRule -DisplayName 'PC Anywhere WebRTC over Tailscale' -ErrorAction SilentlyContinue
    if (-not $rule) {
      New-NetFirewallRule -DisplayName 'PC Anywhere WebRTC over Tailscale' -Direction Inbound -Action Allow -Protocol UDP -LocalPort 48100-48120 -RemoteAddress @('100.64.0.0/10','fd7a:115c:a1e0::/48') -Profile Any -Description 'Allow PC Anywhere WebRTC media from Tailscale IPv4 and IPv6 devices only.' | Out-Null
      $addedFirewall = $true
    } else {
      $rule | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -RemoteAddress @('100.64.0.0/10','fd7a:115c:a1e0::/48')
    }
  }
  & $tailscale serve --bg --https=$servePort --set-path=/agent http://127.0.0.1:47831
  if ($LASTEXITCODE -ne 0) { throw 'Could not add the private agent route.' }
  & $tailscale serve --bg --https=$servePort --set-path=/app http://127.0.0.1:47831
  if ($LASTEXITCODE -ne 0) { throw 'Could not add the private app route.' }
  & $tailscale serve --bg --https=$servePort http://127.0.0.1:8000
  if ($LASTEXITCODE -ne 0) { throw 'Could not add the private WebRTC route.' }
} catch {
  & $tailscale serve --bg --https=$servePort --set-path=/agent off 2>$null | Out-Null
  & $tailscale serve --bg --https=$servePort --set-path=/app off 2>$null | Out-Null
  & $tailscale serve --bg --https=$servePort off 2>$null | Out-Null
  if ($addedFirewall) { Remove-NetFirewallRule -DisplayName 'PC Anywhere WebRTC over Tailscale' -ErrorAction SilentlyContinue }
  throw
}

$root = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
@("PC Anywhere private address: https://${tailnetHost}:$servePort",'PWA path: /app/','Host API path: /agent','Signaling: HTTPS WebSocket to the root route','WebRTC media: UDP ports 48100-48120 across your private tailnet') | Set-Content -LiteralPath (Join-Path $root 'Connection-info.txt') -Encoding UTF8
Set-Content -LiteralPath (Join-Path $root 'TailscaleServePort.txt') -Value $servePort -Encoding ASCII
$privateOrigin = "https://${tailnetHost}:$servePort"
$encodedOrigin = [uri]::EscapeDataString($privateOrigin)
$localSetupUrl = "http://127.0.0.1:47831/app/?agent=$encodedOrigin&setup=1"
Write-Host "Private routes are ready: $privateOrigin/app/"
Write-Host 'The PC app is opening with its private address filled in. Install and sign in to Tailscale on your phone, approve its VPN prompt, then scan the PC Anywhere pairing QR.'
Start-Process $localSetupUrl
