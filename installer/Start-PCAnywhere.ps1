$ErrorActionPreference = 'Continue'
$root = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
$logDir = Join-Path $root 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Keep the remote host reachable while it is plugged in, but let Windows sleep
# normally on battery. This is a user-session power request, not a power-plan edit.
$awakeScript = Join-Path $root 'Keep-PC-Awake.ps1'
$awakePidFile = Join-Path $logDir 'keep-awake.pid'
$awakePid = 0
if (Test-Path -LiteralPath $awakePidFile) { [void][int]::TryParse((Get-Content -LiteralPath $awakePidFile -Raw),[ref]$awakePid) }
$awakeProcess = if ($awakePid -gt 0) { Get-CimInstance Win32_Process -Filter "ProcessId=$awakePid" -ErrorAction SilentlyContinue } else { $null }
if (-not $awakeProcess -or $awakeProcess.CommandLine -notmatch 'Keep-PC-Awake\.ps1') {
  if ((Test-Path -LiteralPath $awakeScript) -and $awakePid -gt 0) { Remove-Item -LiteralPath $awakePidFile -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $awakeScript) {
    $powerProcess = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',"`"$awakeScript`"") -WindowStyle Hidden -PassThru
    Set-Content -LiteralPath $awakePidFile -Value $powerProcess.Id -Encoding ASCII
  }
}

$setupWatcher = Join-Path $root 'Complete-SetupWhenOnline.ps1'
$watcherPidFile = Join-Path $logDir 'setup-watcher.pid'
$watcherPid = 0
if (Test-Path -LiteralPath $watcherPidFile) { [void][int]::TryParse((Get-Content -LiteralPath $watcherPidFile -Raw),[ref]$watcherPid) }
$watcherProcess = if ($watcherPid -gt 0) { Get-CimInstance Win32_Process -Filter "ProcessId=$watcherPid" -ErrorAction SilentlyContinue } else { $null }
if ((Test-Path -LiteralPath $setupWatcher) -and (-not $watcherProcess -or $watcherProcess.CommandLine -notmatch 'Complete-SetupWhenOnline\.ps1')) {
  if ($watcherPid -gt 0) { Remove-Item -LiteralPath $watcherPidFile -Force -ErrorAction SilentlyContinue }
  $watcher = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',"`"$setupWatcher`"") -WindowStyle Hidden -PassThru
  Set-Content -LiteralPath $watcherPidFile -Value $watcher.Id -Encoding ASCII
}

$agentExe = Join-Path $root 'pc-anywhere-host.exe'
$agentProcess = Get-CimInstance Win32_Process -Filter "Name='pc-anywhere-host.exe'" -ErrorAction SilentlyContinue
if ((Test-Path $agentExe) -and -not $agentProcess) {
  Start-Process -FilePath $agentExe -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'host.log') -RedirectStandardError (Join-Path $logDir 'host-error.log') | Out-Null
}

$sunshineDir = Join-Path $root 'Sunshine-WebRTC\Sunshine'
$sunshineExe = Join-Path $sunshineDir 'sunshine.exe'
$config = Join-Path $root 'profile\sunshine.conf'
$streamPidFile = Join-Path $logDir 'stream-host.pid'
$running = Get-CimInstance Win32_Process -Filter "Name='sunshine.exe'" -ErrorAction SilentlyContinue
$knownPid = 0
if (Test-Path -LiteralPath $streamPidFile) { [void][int]::TryParse((Get-Content -LiteralPath $streamPidFile -Raw),[ref]$knownPid) }
$customRunning = $running | Where-Object {
  ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($sunshineDir,[System.StringComparison]::OrdinalIgnoreCase)) -or
  ($knownPid -gt 0 -and $_.ProcessId -eq $knownPid)
}
$otherSunshine = $running | Where-Object { -not $_.ExecutablePath -or -not $_.ExecutablePath.StartsWith($sunshineDir,[System.StringComparison]::OrdinalIgnoreCase) }
$hostLog = Join-Path $logDir 'host.log'
if ($customRunning) {
  Set-Content -LiteralPath $streamPidFile -Value $customRunning.ProcessId -Encoding ASCII
} elseif ((Test-Path $sunshineExe) -and (Test-Path $config)) {
  $configText = Get-Content -LiteralPath $config -Raw
  $webrtcMatch = [regex]::Match($configText,'(?m)^\s*webrtc_port\s*=\s*(\d+)')
  $baseMatch = [regex]::Match($configText,'(?m)^\s*port\s*=\s*(\d+)')
  $webrtcPort = if ($webrtcMatch.Success) { [int]$webrtcMatch.Groups[1].Value } else { 8000 }
  $basePort = if ($baseMatch.Success) { [int]$baseMatch.Groups[1].Value } else { 47989 }
  $requiredTcpPorts = @($webrtcPort,$basePort,$basePort + 1)
  $listening = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $requiredTcpPorts -contains $_.LocalPort })
  if ($listening.Count -gt 0) {
    $occupied = ($listening | ForEach-Object { "$($_.LocalPort) (PID $($_.OwningProcess))" } | Sort-Object -Unique) -join ', '
    Add-Content -LiteralPath $hostLog -Value "$(Get-Date -Format o) PC Anywhere streaming host was not started because its configured TCP port(s) are already in use: $occupied. The existing processes were left untouched."
  } else {
    if ($otherSunshine) {
      Add-Content -LiteralPath $hostLog -Value "$(Get-Date -Format o) Existing Sunshine detected. Leaving its service and profile unchanged; starting PC Anywhere's separate WebRTC-only profile on port $webrtcPort."
    }
    $streamProcess = Start-Process -FilePath $sunshineExe -ArgumentList @("`"$config`"") -WorkingDirectory $sunshineDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'stream-host.log') -RedirectStandardError (Join-Path $logDir 'stream-host-error.log') -PassThru
    Set-Content -LiteralPath $streamPidFile -Value $streamProcess.Id -Encoding ASCII
    Start-Sleep -Seconds 3
    $streamProcess.Refresh()
    if ($streamProcess.HasExited) {
      Remove-Item -LiteralPath $streamPidFile -Force -ErrorAction SilentlyContinue
      $tail = Get-Content -LiteralPath (Join-Path $logDir 'stream-host-error.log') -Tail 12 -ErrorAction SilentlyContinue
      Add-Content -LiteralPath $hostLog -Value "$(Get-Date -Format o) PC Anywhere's WebRTC process exited during startup. See stream-host-error.log. $($tail -join ' ')"
    } else {
      Add-Content -LiteralPath $hostLog -Value "$(Get-Date -Format o) PC Anywhere's WebRTC-only streaming host started with PID $($streamProcess.Id) on signaling port $webrtcPort."
    }
  }
} else {
  Add-Content -LiteralPath $hostLog -Value "$(Get-Date -Format o) PC Anywhere streaming files are missing. Run the setup installer again to restore the host."
}
