param(
  [string]$PayloadRoot = $PSScriptRoot,
  [switch]$SkipStart
)
$ErrorActionPreference = 'Stop'
function Get-Sha256Hex([string]$path) {
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($path)
  try { -join ($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) }
  finally { $stream.Dispose(); $algorithm.Dispose() }
}
$installRoot = Join-Path $env:LOCALAPPDATA 'PCAnywhere'
$profileDir = Join-Path $installRoot 'profile'
$logDir = Join-Path $installRoot 'logs'
$webrtcZip = Join-Path $PayloadRoot 'Sunshine-WebRTC-Windows-AMD64-lite.zip'

if (-not (Test-Path (Join-Path $PayloadRoot 'pc-anywhere-host.exe'))) { throw 'The PC Anywhere host payload is missing.' }
New-Item -ItemType Directory -Force -Path $installRoot,$profileDir,$logDir | Out-Null
Copy-Item -LiteralPath (Join-Path $PayloadRoot 'pc-anywhere-host.exe') -Destination (Join-Path $installRoot 'pc-anywhere-host.exe') -Force
if (Test-Path (Join-Path $PayloadRoot 'web')) {
  $webPath = Join-Path $installRoot 'web'
  New-Item -ItemType Directory -Force -Path $webPath | Out-Null
  Copy-Item -Path (Join-Path $PayloadRoot 'web\*') -Destination $webPath -Recurse -Force
}

$portableRoot = Join-Path $installRoot 'Sunshine-WebRTC'
$sunshineExe = Join-Path $portableRoot 'Sunshine\sunshine.exe'
if (-not (Test-Path $sunshineExe)) {
  if (-not (Test-Path $webrtcZip)) { throw 'The pinned Sunshine WebRTC host archive is missing.' }
  Expand-Archive -LiteralPath $webrtcZip -DestinationPath $portableRoot -Force
}

$configPath = Join-Path $profileDir 'sunshine.conf'
$appsPath = Join-Path $profileDir 'apps.json'
if (-not (Test-Path $configPath)) { Copy-Item -LiteralPath (Join-Path $PayloadRoot 'sunshine.conf') -Destination $configPath }
if (-not (Test-Path $appsPath)) { Copy-Item -LiteralPath (Join-Path $PayloadRoot 'apps.json') -Destination $appsPath }

# Prefer Sunshine's maintained, licensed Virtual HID driver when available, with
# the signed ViGEmBus fallback for Xbox 360/DualShock 4 when it is not.
$sunshineConfig = Get-Content -LiteralPath $configPath -Raw
foreach ($setting in @(@{ Name='gamepad_driver'; Value='all' },@{ Name='gamepad'; Value='auto' })) {
  $pattern = '(?m)^\s*' + [regex]::Escape($setting.Name) + '\s*=.*$'
  $replacement = "$($setting.Name) = $($setting.Value)"
  if ($sunshineConfig -match $pattern) { $sunshineConfig = [regex]::Replace($sunshineConfig,$pattern,$replacement) }
  else { $sunshineConfig = $sunshineConfig.TrimEnd() + "`r`n$replacement`r`n" }
}
Set-Content -LiteralPath $configPath -Value $sunshineConfig -Encoding UTF8

Add-Type -AssemblyName System.Windows.Forms
$gamepadInstallState = 'The Xbox 360 virtual gamepad driver is installed.'
$vigemSetup = Join-Path $PayloadRoot 'ViGEmBus-Setup.exe'
$vigemService = Get-CimInstance Win32_SystemDriver -Filter "Name='ViGEmBus'" -ErrorAction SilentlyContinue
if (-not $vigemService -or $vigemService.State -ne 'Running') {
  if (-not (Test-Path -LiteralPath $vigemSetup)) {
    $gamepadInstallState = 'The optional ViGEmBus installer is missing. Games that require a gamepad may not receive controller input.'
  } else {
    $hash = Get-Sha256Hex $vigemSetup
    if ($hash -ne '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a') {
      throw 'The optional ViGEmBus installer did not pass its pinned SHA-256 verification.'
    }
    try {
      $driverProcess = Start-Process -FilePath $vigemSetup -Verb RunAs -Wait -PassThru
      if ($driverProcess.ExitCode -notin @(0,3010)) { throw "ViGEmBus setup returned exit code $($driverProcess.ExitCode)." }
      Start-Sleep -Seconds 2
      $vigemService = Get-CimInstance Win32_SystemDriver -Filter "Name='ViGEmBus'" -ErrorAction SilentlyContinue
      if ($vigemService -and $vigemService.State -eq 'Running') { $gamepadInstallState = 'The Xbox 360 virtual gamepad driver is installed and running.' }
      elseif ($driverProcess.ExitCode -eq 3010) { $gamepadInstallState = 'ViGEmBus setup requires a Windows restart before games can use the virtual gamepad.' }
      else { $gamepadInstallState = 'ViGEmBus setup completed, but Windows has not started the driver yet. Restart Windows and retry if games do not see a controller.' }
    } catch {
      $gamepadInstallState = "The virtual gamepad driver was not installed: $($_.Exception.Message) Touch controls remain available, but some games may ignore them."
    }
  }
}

$startupScript = Join-Path $installRoot 'Start-PCAnywhere.ps1'
$stopScript = Join-Path $installRoot 'Stop-PCAnywhere.ps1'
foreach ($scriptName in @('Start-PCAnywhere.ps1','Stop-PCAnywhere.ps1','Setup-Tailnet.ps1','Uninstall-PCAnywhere.ps1')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $scriptName) -Destination (Join-Path $installRoot $scriptName) -Force
}

$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$startCommand = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startupScript`""
New-Item -Path $runKey -Force | Out-Null
Set-ItemProperty -Path $runKey -Name 'PCAnywhereHost' -Value $startCommand

$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\PC Anywhere'
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
$shell = New-Object -ComObject WScript.Shell
foreach ($item in @(@{ Name='Open PC Anywhere.lnk'; Args="-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startupScript`"" }, @{ Name='Finish Remote Setup.lnk'; Args="-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $installRoot 'Setup-Tailnet.ps1')`"" }, @{ Name='Stop PC Anywhere.lnk'; Args="-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$stopScript`"" })) {
  $shortcut = $shell.CreateShortcut((Join-Path $startMenu $item.Name))
  $shortcut.TargetPath = Join-Path $PSHOME 'powershell.exe'
  $shortcut.Arguments = $item.Args
  $shortcut.WorkingDirectory = $installRoot
  $shortcut.IconLocation = "$(Join-Path $installRoot 'pc-anywhere-host.exe'),0"
  $shortcut.Save()
}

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

$tailscaleCli = Find-TailscaleCli
$tailscaleInstallState = ''
if (-not $tailscaleCli) {
  $runningInstaller = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'tailscale-setup*.exe' -or $_.CommandLine -match 'tailscale-setup[^\s]*\.exe' } | Select-Object -First 1
  if ($runningInstaller) {
    $tailscaleInstallState = 'A Tailscale installer is already open. Finish its prompts, sign in on this PC, then use Start Menu → PC Anywhere → Finish Remote Setup.'
  } else {
    $tailscaleInstaller = Join-Path $env:TEMP 'PCAnywhere-Tailscale-Setup.exe'
    try {
      [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
      Invoke-WebRequest -Uri 'https://pkgs.tailscale.com/stable/tailscale-setup-latest.exe' -OutFile $tailscaleInstaller -UseBasicParsing
      $signature = Get-AuthenticodeSignature -FilePath $tailscaleInstaller
      if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Tailscale') {
        throw 'The downloaded Tailscale installer did not pass its publisher signature check.'
      }
      $tailscaleProcess = Start-Process -FilePath $tailscaleInstaller -Wait -PassThru
      if ($tailscaleProcess.ExitCode -ne 0) { throw "Tailscale setup returned exit code $($tailscaleProcess.ExitCode)." }
      $tailscaleCli = Find-TailscaleCli
      if (-not $tailscaleCli) { throw 'Tailscale setup finished but the command line client was not found. Restart Windows and try Finish Remote Setup.' }
      $tailscaleInstallState = 'Tailscale was installed and its sign-in window is ready. Sign in with the same account you will use on your phone.'
    } catch {
      $tailscaleInstallState = "Tailscale could not be installed automatically: $($_.Exception.Message) Install it from https://tailscale.com/download, then use Start Menu → PC Anywhere → Finish Remote Setup."
    } finally {
      Remove-Item -LiteralPath $tailscaleInstaller -Force -ErrorAction SilentlyContinue
    }
  }
} else {
  $tailscaleInstallState = 'Tailscale is already installed. Sign in on this PC, then use Finish Remote Setup.'
}

if ($tailscaleCli) {
  $tailscaleUi = Join-Path (Split-Path $tailscaleCli) 'tailscale-ipn.exe'
  if (Test-Path -LiteralPath $tailscaleUi) { Start-Process -FilePath $tailscaleUi -ErrorAction SilentlyContinue }
}

if (-not $SkipStart) { & $startupScript }
if (-not $SkipStart) { Start-Process 'https://127.0.0.1:48191' -ErrorAction SilentlyContinue }
$existingSunshine = Get-CimInstance Win32_Process -Filter "Name='sunshine.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and -not $_.ExecutablePath.StartsWith($portableRoot,[System.StringComparison]::OrdinalIgnoreCase) }
$streamState = if ($existingSunshine) { 'Your existing Sunshine service and settings were left untouched. PC Anywhere starts its separate WebRTC-only host on dedicated ports.' } else { 'The separate WebRTC streaming host was started in your Windows user session.' }
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.MessageBox]::Show("PC Anywhere is installed for your Windows account.`n`n$gamepadInstallState`n`n$tailscaleInstallState`n`n$streamState`n`nSunshine's local setup page was opened. On first use, create a Sunshine username and password there. Keep them private; PC Anywhere will use Sunshine's own device approval.`n`nOn your phone, install Tailscale from its app store and sign in to the same account. Approve the phone's VPN prompt. USB is optional; Windows cannot silently install or approve apps on iPhone or Android.`n`nWhen both devices show connected, open Start Menu → PC Anywhere → Finish Remote Setup. Windows will ask you to approve the private network routes.",'PC Anywhere setup',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Information) | Out-Null
