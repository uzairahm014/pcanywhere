$root = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
$streamPidFile = Join-Path $root 'logs\stream-host.pid'
$awakePidFile = Join-Path $root 'logs\keep-awake.pid'
$watcherPidFile = Join-Path $root 'logs\setup-watcher.pid'
foreach ($tracked in @(@{Path=$awakePidFile; Match='Keep-PC-Awake\.ps1'},@{Path=$watcherPidFile; Match='Complete-SetupWhenOnline\.ps1'})) {
  $trackedPid = 0
  if (Test-Path -LiteralPath $tracked.Path) {
    if ([int]::TryParse((Get-Content -LiteralPath $tracked.Path -Raw),[ref]$trackedPid) -and $trackedPid -gt 0) {
      $trackedProcess = Get-CimInstance Win32_Process -Filter "ProcessId=$trackedPid" -ErrorAction SilentlyContinue
      if ($trackedProcess -and $trackedProcess.CommandLine -match $tracked.Match) { Stop-Process -Id $trackedPid -Force -ErrorAction SilentlyContinue }
    }
    Remove-Item -LiteralPath $tracked.Path -Force -ErrorAction SilentlyContinue
  }
}
$knownStreamPid = 0
if (Test-Path -LiteralPath $streamPidFile) { [void][int]::TryParse((Get-Content -LiteralPath $streamPidFile -Raw),[ref]$knownStreamPid) }
$hostProcesses = Get-CimInstance Win32_Process -Filter "Name='pc-anywhere-host.exe'" -ErrorAction SilentlyContinue
foreach ($process in $hostProcesses) {
  if ($process.ExecutablePath -and $process.ExecutablePath.StartsWith($root,[System.StringComparison]::OrdinalIgnoreCase)) { Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue }
}
$sunshineDir = Join-Path $root 'Sunshine-WebRTC\Sunshine'
$sunshineProcesses = Get-CimInstance Win32_Process -Filter "Name='sunshine.exe'" -ErrorAction SilentlyContinue
foreach ($process in $sunshineProcesses) {
  if (($process.ExecutablePath -and $process.ExecutablePath.StartsWith($sunshineDir,[System.StringComparison]::OrdinalIgnoreCase)) -or ($knownStreamPid -gt 0 -and $process.ProcessId -eq $knownStreamPid)) { Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue }
}
Remove-Item -LiteralPath $streamPidFile -Force -ErrorAction SilentlyContinue
Write-Host 'PC Anywhere host processes were stopped. Your separately installed Sunshine was left running.'
