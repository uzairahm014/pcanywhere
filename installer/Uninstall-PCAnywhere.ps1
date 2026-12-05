[CmdletBinding(SupportsShouldProcess=$true)]
param([switch]$RemoveUserData, [switch]$KeepTailnetRoutes)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
if (-not (Test-Path $root)) { Write-Host 'PC Anywhere is not installed for this account.'; exit 0 }
if (-not $PSCmdlet.ShouldProcess($root, 'Uninstall PC Anywhere')) { return }
if (-not $WhatIfPreference) {
  $answer = Read-Host 'Remove PC Anywhere host files and startup entry? Your separately installed Sunshine will be kept. Type REMOVE to continue'
  if ($answer -ne 'REMOVE') { Write-Host 'Uninstall cancelled.'; exit 0 }
}

$tailscale = Get-Command tailscale.exe -ErrorAction SilentlyContinue
if (-not $tailscale) {
  $candidate = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
  if (Test-Path -LiteralPath $candidate) { $tailscale = @{ Source = $candidate } }
}
if (-not $KeepTailnetRoutes -and $tailscale) {
  $servePortFile = Join-Path $root 'TailscaleServePort.txt'
  $servePort = 443
  if (Test-Path -LiteralPath $servePortFile) { [void][int]::TryParse((Get-Content -LiteralPath $servePortFile -Raw),[ref]$servePort) }
  $routeStatus = (& $tailscale.Source serve status 2>&1 | Out-String)
  if ($routeStatus -match '/agent|/app|127\.0\.0\.1:8000') {
    Write-Host 'Removing the PC Anywhere routes from its dedicated Tailscale Serve port...'
    & $tailscale.Source serve --bg --https=$servePort --set-path=/agent off 2>$null | Out-Null
    & $tailscale.Source serve --bg --https=$servePort --set-path=/app off 2>$null | Out-Null
    if ($routeStatus -match "https://[^\s:]+:$servePort" -or $routeStatus -match 'http://127\.0\.0\.1:8000') { & $tailscale.Source serve --bg --https=$servePort off 2>$null | Out-Null }
  }
}

try { & (Join-Path $root 'Stop-PCAnywhere.ps1') } catch {}
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
Remove-ItemProperty -Path $runKey -Name 'PCAnywhereHost' -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\PC Anywhere') -Recurse -Force -ErrorAction SilentlyContinue
try { Remove-NetFirewallRule -DisplayName 'PC Anywhere WebRTC over Tailscale' -ErrorAction SilentlyContinue } catch { Write-Host 'Run PowerShell as administrator to remove the optional firewall rule.' }

if ($RemoveUserData) {
  $data = Join-Path $env:LOCALAPPDATA 'PCAnywhere\data'
  if (Test-Path $data) { Remove-Item -LiteralPath $data -Recurse -Force }
}
if ($RemoveUserData) { Remove-Item -LiteralPath $root -Recurse -Force }
else {
  Get-ChildItem -LiteralPath $root -Force | Where-Object { $_.Name -notin @('data','Connection-info.txt') } | Remove-Item -Recurse -Force
  Write-Host 'Saved device authorisations and logs remain under %LOCALAPPDATA%\PCAnywhere\data.'
}
Write-Host 'PC Anywhere was removed. Your original Sunshine installation and settings were left alone.'
