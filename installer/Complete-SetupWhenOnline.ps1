$ErrorActionPreference = 'SilentlyContinue'
$installRoot = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
$setupScript = Join-Path $installRoot 'Setup-Tailnet.ps1'
$marker = Join-Path $installRoot 'tailnet-setup-requested.txt'
$log = Join-Path $installRoot 'logs\setup-watcher.log'

if (-not (Test-Path -LiteralPath $setupScript)) { exit 0 }
if (Test-Path -LiteralPath $marker) { exit 0 }

function Find-TailscaleCli {
  $command = Get-Command tailscale.exe -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  foreach ($candidate in @(
    (Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Tailscale\tailscale.exe')
  )) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

while (-not (Test-Path -LiteralPath $marker)) {
  try {
    $tailscale = Find-TailscaleCli
    if (-not $tailscale) { Start-Sleep -Seconds 15; continue }
    $statusText = & $tailscale status --json 2>$null
    $status = ($statusText -join "`n") | ConvertFrom-Json
    if ($status.BackendState -eq 'Running' -and $status.Self.DNSName) {
      "$(Get-Date -Format o) Tailscale is connected; requesting permission to configure private PC Anywhere routes." | Add-Content -LiteralPath $log
      Set-Content -LiteralPath $marker -Value (Get-Date -Format o) -Encoding ASCII
      $arguments = @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$setupScript`"")
      try {
        Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments | Out-Null
      } catch {
        "$(Get-Date -Format o) The Windows approval dialog was declined or closed. Use Start Menu > PC Anywhere > Finish Remote Setup to try again." | Add-Content -LiteralPath $log
      }
      exit 0
    }
  } catch {
    "$(Get-Date -Format o) Waiting for Tailscale sign-in." | Add-Content -LiteralPath $log
  }
  Start-Sleep -Seconds 12
}
