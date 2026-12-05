param([string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
function Get-Sha256Hex([string]$path) {
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($path)
  try { -join ($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) }
  finally { $stream.Dispose(); $algorithm.Dispose() }
}
function Set-PowerShellUtf8Bom([string]$path) {
  $text = [System.IO.File]::ReadAllText($path,[System.Text.Encoding]::UTF8)
  [System.IO.File]::WriteAllText($path,$text,[System.Text.UTF8Encoding]::new($true))
}
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$outputs = Join-Path $projectRoot 'outputs'
if (-not [string]::IsNullOrWhiteSpace($OutputDirectory)) {
  $outputs = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputDirectory))
  $projectPrefix = $projectRoot.TrimEnd('\','/') + [System.IO.Path]::DirectorySeparatorChar
  if (-not $outputs.StartsWith($projectPrefix,[System.StringComparison]::OrdinalIgnoreCase)) { throw 'The output directory must stay inside the project folder.' }
}
$workRoot = Join-Path $projectRoot 'work'
$sunshineArchive = Join-Path $workRoot 'Sunshine-Windows-AMD64-lite.zip'
$sunshineMetadata = Join-Path $workRoot 'Sunshine-WebRTC-ARCHIVE.txt'
$vigemInstaller = Join-Path $workRoot 'dependencies\ViGEmBus_1.22.0_x64_x86_arm64.exe'
$vigemLicense = Join-Path $workRoot 'dependencies\ViGEmBus-LICENSE.txt'
$hostExe = Join-Path $projectRoot 'host\dist\pc-anywhere-host.exe'
$desktopClient = Join-Path $projectRoot 'desktop-release\PC-ANYWHERE-CLIENT-Setup.exe'
$webDist = Join-Path $projectRoot 'dist'
$iexpress = Join-Path $env:WINDIR 'System32\iexpress.exe'
$stageRoot = Join-Path $workRoot ('pc-anywhere-release-' + [Guid]::NewGuid().ToString('N'))
$payloadRoot = Join-Path $stageRoot 'install-payload'
$iexpressRoot = Join-Path $stageRoot 'iexpress-files'
$sourceRoot = Join-Path $stageRoot 'source-code'
$frontendRoot = Join-Path $stageRoot 'frontend-source'
$backendRoot = Join-Path $stageRoot 'backend-source'
$releaseRoot = Join-Path $stageRoot 'release-files'

foreach ($required in @($sunshineArchive,$sunshineMetadata,$vigemInstaller,$vigemLicense,$hostExe,(Join-Path $webDist 'index.html'),$iexpress)) {
  if (-not (Test-Path -LiteralPath $required)) { throw "Required release input is missing: $required" }
}
$vigemHash = Get-Sha256Hex $vigemInstaller
if ($vigemHash -ne '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a') {
  throw "The bundled ViGEmBus installer SHA-256 did not match its pinned release: $vigemHash"
}
New-Item -ItemType Directory -Force -Path $outputs,$payloadRoot,$iexpressRoot,$sourceRoot,$frontendRoot,$backendRoot,$releaseRoot | Out-Null

Copy-Item -LiteralPath $hostExe -Destination (Join-Path $payloadRoot 'pc-anywhere-host.exe')
New-Item -ItemType Directory -Force -Path (Join-Path $payloadRoot 'web') | Out-Null
Copy-Item -Path (Join-Path $webDist '*') -Destination (Join-Path $payloadRoot 'web') -Recurse -Force
Copy-Item -LiteralPath $sunshineArchive -Destination (Join-Path $payloadRoot 'Sunshine-WebRTC-Windows-AMD64-lite.zip')
Copy-Item -LiteralPath $sunshineMetadata -Destination (Join-Path $payloadRoot 'Sunshine-WebRTC-ARCHIVE.txt')
Copy-Item -LiteralPath $vigemInstaller -Destination (Join-Path $payloadRoot 'ViGEmBus-Setup.exe')
Copy-Item -LiteralPath $vigemLicense -Destination (Join-Path $payloadRoot 'ViGEmBus-LICENSE.txt')
foreach ($name in @('Install-PCAnywhere.ps1','Start-PCAnywhere.ps1','Stop-PCAnywhere.ps1','Setup-Tailnet.ps1','Complete-SetupWhenOnline.ps1','Keep-PC-Awake.ps1','Uninstall-PCAnywhere.ps1','sunshine.conf','apps.json')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot "installer\$name") -Destination (Join-Path $payloadRoot $name)
}
Get-ChildItem -LiteralPath $payloadRoot -Filter '*.ps1' -File | ForEach-Object { Set-PowerShellUtf8Bom $_.FullName }

$installerPayload = Join-Path $iexpressRoot 'PC-ANYWHERE-INSTALL-PAYLOAD.zip'
Compress-Archive -Path (Join-Path $payloadRoot '*') -DestinationPath $installerPayload -CompressionLevel Optimal -Force
Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\SetupBootstrap.ps1') -Destination (Join-Path $iexpressRoot 'SetupBootstrap.ps1')
Set-PowerShellUtf8Bom (Join-Path $iexpressRoot 'SetupBootstrap.ps1')
$setupExe = Join-Path $releaseRoot 'PC-ANYWHERE-SETUP.exe'
$sedPath = Join-Path $stageRoot 'PC-ANYWHERE-SETUP.sed'
$sed = @"
[Version]
Class=IEXPRESS
SEDVersion=3
[Options]
PackagePurpose=InstallApp
ShowInstallProgramWindow=1
HideExtractAnimation=1
UseLongFileName=1
InsideCompressed=0
CAB_FixedSize=0
CAB_ResvCodeSigning=0
RebootMode=N
InstallPrompt=%InstallPrompt%
DisplayLicense=%DisplayLicense%
FinishMessage=%FinishMessage%
TargetName=%TargetName%
FriendlyName=%FriendlyName%
AppLaunched=%AppLaunched%
PostInstallCmd=<None>
AdminQuietInstCmd=
UserQuietInstCmd=
SourceFiles=SourceFiles
[Strings]
InstallPrompt=Start the PC Anywhere per-user setup.
DisplayLicense=
FinishMessage=PC Anywhere setup finished.
TargetName=$setupExe
FriendlyName=PC Anywhere Setup
AppLaunched=powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File SetupBootstrap.ps1
FILE0="SetupBootstrap.ps1"
FILE1="PC-ANYWHERE-INSTALL-PAYLOAD.zip"
[SourceFiles]
SourceFiles0=$iexpressRoot\
[SourceFiles0]
%FILE0%=
%FILE1%=
"@
Set-Content -LiteralPath $sedPath -Value $sed -Encoding ASCII
$buildProcess = Start-Process -FilePath $iexpress -ArgumentList @('/N','/Q','/M',$sedPath) -WorkingDirectory $stageRoot -WindowStyle Hidden -Wait -PassThru
if (-not (Test-Path -LiteralPath $setupExe) -or (Get-Item -LiteralPath $setupExe).Length -lt 1MB) { throw "IExpress could not build the Windows setup executable (exit $($buildProcess.ExitCode))." }

$sourceDirs = @('src','api','public','scripts','tests','installer','desktop','.github')
foreach ($directory in $sourceDirs) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination $sourceRoot -Recurse -Force
}
Get-ChildItem -LiteralPath $sourceRoot -Filter '*.ps1' -File -Recurse | ForEach-Object { Set-PowerShellUtf8Bom $_.FullName }
New-Item -ItemType Directory -Force -Path (Join-Path $sourceRoot 'host') | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'host\agent.cjs') -Destination (Join-Path $sourceRoot 'host\agent.cjs')
foreach ($file in @('index.html','icon.svg','vite.config.js','vercel.json','.vercelignore','.gitignore','package.json','package-lock.json','README.md','LICENSE','THIRD-PARTY-NOTICES.md')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination (Join-Path $sourceRoot $file)
}
Copy-Item -LiteralPath $vigemLicense -Destination (Join-Path $sourceRoot 'ViGEmBus-LICENSE.txt') -Force
Copy-Item -LiteralPath $sunshineMetadata -Destination (Join-Path $sourceRoot 'Sunshine-WebRTC-ARCHIVE.txt') -Force
$sourceZip = Join-Path $releaseRoot 'PC-ANYWHERE-SOURCE.zip'
Compress-Archive -Path (Join-Path $sourceRoot '*') -DestinationPath $sourceZip -CompressionLevel Optimal -Force

foreach ($directory in @('src','api','public')) { Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination $frontendRoot -Recurse -Force }
foreach ($file in @('index.html','vite.config.js','vercel.json','.vercelignore','.gitignore','package.json','package-lock.json','README.md','LICENSE')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination $frontendRoot -Force
}
$frontendZip = Join-Path $releaseRoot 'PC-ANYWHERE-FRONTEND.zip'
Compress-Archive -Path (Join-Path $frontendRoot '*') -DestinationPath $frontendZip -CompressionLevel Optimal -Force

New-Item -ItemType Directory -Force -Path (Join-Path $backendRoot 'host') | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'host\agent.cjs') -Destination (Join-Path $backendRoot 'host\agent.cjs') -Force
Copy-Item -LiteralPath $hostExe -Destination (Join-Path $backendRoot 'pc-anywhere-host.exe') -Force
New-Item -ItemType Directory -Force -Path (Join-Path $backendRoot 'web') | Out-Null
Copy-Item -Path (Join-Path $webDist '*') -Destination (Join-Path $backendRoot 'web') -Recurse -Force
Copy-Item -LiteralPath $sunshineArchive -Destination (Join-Path $backendRoot 'Sunshine-WebRTC-Windows-AMD64-lite.zip') -Force
Copy-Item -LiteralPath $sunshineMetadata -Destination (Join-Path $backendRoot 'Sunshine-WebRTC-ARCHIVE.txt') -Force
Copy-Item -LiteralPath $vigemInstaller -Destination (Join-Path $backendRoot 'ViGEmBus-Setup.exe') -Force
Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\sunshine.conf') -Destination (Join-Path $backendRoot 'sunshine.conf') -Force
Copy-Item -LiteralPath (Join-Path $projectRoot 'installer\apps.json') -Destination (Join-Path $backendRoot 'apps.json') -Force
foreach ($directory in @('installer')) { Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination $backendRoot -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $backendRoot 'scripts') | Out-Null
foreach ($file in @('build-host.mjs','download-sunshine.mjs','download-vigem.mjs')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot "scripts\$file") -Destination (Join-Path $backendRoot "scripts\$file") -Force
}
Get-ChildItem -LiteralPath $backendRoot -Filter '*.ps1' -File -Recurse | ForEach-Object { Set-PowerShellUtf8Bom $_.FullName }
foreach ($file in @('README.md','LICENSE','THIRD-PARTY-NOTICES.md')) {
  Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination $backendRoot -Force
}
Copy-Item -LiteralPath $vigemLicense -Destination (Join-Path $backendRoot 'ViGEmBus-LICENSE.txt') -Force
@'
@echo off
setlocal
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-Backend.ps1"
'@ | Set-Content -LiteralPath (Join-Path $backendRoot 'Start-Backend.cmd') -Encoding ASCII
@'
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot 'installer\Install-PCAnywhere.ps1'
if (-not (Test-Path -LiteralPath $installer)) { throw 'The Windows backend installer is missing.' }
& $installer -PayloadRoot $PSScriptRoot
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { throw "The Windows host setup returned exit code $LASTEXITCODE." }
'@ | Set-Content -LiteralPath (Join-Path $backendRoot 'Install-Backend.ps1') -Encoding UTF8
$backendHash = Get-Sha256Hex (Join-Path $backendRoot 'ViGEmBus-Setup.exe')
if ($backendHash -ne '89220a7865076b342892f98865f3499fb7c4cfd673159e89d352c360fd014c6a') { throw 'The backend ZIP gamepad installer payload failed its SHA-256 check.' }
$backendZip = Join-Path $releaseRoot 'PC-ANYWHERE-BACKEND.zip'
Compress-Archive -Path (Join-Path $backendRoot '*') -DestinationPath $backendZip -CompressionLevel Optimal -Force

foreach ($file in @('README.md','LICENSE','THIRD-PARTY-NOTICES.md')) { Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination (Join-Path $releaseRoot $file) }
Copy-Item -LiteralPath $vigemLicense -Destination (Join-Path $releaseRoot 'ViGEmBus-LICENSE.txt')
Copy-Item -LiteralPath $sunshineMetadata -Destination (Join-Path $releaseRoot 'Sunshine-WebRTC-ARCHIVE.txt') -Force
$getSha256 = {
  param([string]$path)
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  $stream = [System.IO.File]::OpenRead($path)
  try { -join ($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) }
  finally { $stream.Dispose(); $algorithm.Dispose() }
}
$desktopPackages = Get-ChildItem -LiteralPath (Split-Path $desktopClient) -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^PC-ANYWHERE-CLIENT-.*\.(exe|dmg|deb)$' }
foreach ($package in $desktopPackages) { Copy-Item -LiteralPath $package.FullName -Destination (Join-Path $releaseRoot $package.Name) -Force }
$hashes = Get-ChildItem -LiteralPath $releaseRoot -File | Sort-Object Name | ForEach-Object { "$(& $getSha256 $_.FullName)  $($_.Name)" }
Set-Content -LiteralPath (Join-Path $releaseRoot 'SHA256SUMS.txt') -Value $hashes -Encoding ASCII

$outerZip = Join-Path $outputs 'PC-ANYWHERE-RELEASE.zip'
$outerSetup = Join-Path $outputs 'PC-ANYWHERE-SETUP.exe'
Compress-Archive -Path (Join-Path $releaseRoot '*') -DestinationPath $outerZip -CompressionLevel Optimal -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem
$releaseArchive = [System.IO.Compression.ZipFile]::OpenRead($outerZip)
try {
  $archiveEntries = @{}
  foreach ($entry in $releaseArchive.Entries) { $archiveEntries[$entry.FullName] = $entry }
  $checksumsEntry = $archiveEntries['SHA256SUMS.txt']
  if (-not $checksumsEntry) { throw 'The release ZIP is missing its checksum file.' }
  $reader = [System.IO.StreamReader]::new($checksumsEntry.Open())
  try { $archiveChecksums = $reader.ReadToEnd() -split "`r?`n" }
  finally { $reader.Dispose() }
  foreach ($line in $archiveChecksums) {
    if (-not $line) { continue }
    if ($line -notmatch '^([0-9a-f]{64})  (.+)$') { throw "Invalid release ZIP checksum line: $line" }
    $entry = $archiveEntries[$Matches[2]]
    if (-not $entry) { throw "The release ZIP checksum target is missing: $($Matches[2])" }
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $stream = $entry.Open()
    try { $entryHash = -join ($algorithm.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) }
    finally { $stream.Dispose(); $algorithm.Dispose() }
    if ($entryHash -ne $Matches[1]) { throw "The release ZIP checksum did not match: $($Matches[2])" }
  }
} finally { $releaseArchive.Dispose() }
Copy-Item -LiteralPath $setupExe -Destination $outerSetup -Force
Copy-Item -LiteralPath (Join-Path $releaseRoot 'ViGEmBus-LICENSE.txt') -Destination (Join-Path $outputs 'ViGEmBus-LICENSE.txt') -Force
foreach ($name in @('PC-ANYWHERE-SOURCE.zip','PC-ANYWHERE-FRONTEND.zip','PC-ANYWHERE-BACKEND.zip','SHA256SUMS.txt')) {
  Copy-Item -LiteralPath (Join-Path $releaseRoot $name) -Destination (Join-Path $outputs $name) -Force
}
Copy-Item -LiteralPath $sunshineMetadata -Destination (Join-Path $outputs 'Sunshine-WebRTC-ARCHIVE.txt') -Force
Get-ChildItem -LiteralPath $releaseRoot -File | Where-Object { $_.Name -match '^PC-ANYWHERE-CLIENT-.*\.(exe|dmg|deb)$' } | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $outputs $_.Name) -Force }
$outputHashes = Get-ChildItem -LiteralPath $outputs -File | Where-Object { $_.Name -clike 'PC-ANYWHERE-*' -or $_.Name -ceq 'ViGEmBus-LICENSE.txt' -or $_.Name -ceq 'Sunshine-WebRTC-ARCHIVE.txt' } | Sort-Object Name | ForEach-Object { "$(& $getSha256 $_.FullName)  $($_.Name)" }
Set-Content -LiteralPath (Join-Path $outputs 'SHA256SUMS.txt') -Value $outputHashes -Encoding ASCII

$resolvedStage = (Resolve-Path $stageRoot).Path
$resolvedWork = (Resolve-Path $workRoot).Path
if (-not $resolvedStage.StartsWith($resolvedWork,[System.StringComparison]::OrdinalIgnoreCase)) { throw 'Refusing to clean a release staging folder outside the project work directory.' }
Remove-Item -LiteralPath $resolvedStage -Recurse -Force
Get-ChildItem -LiteralPath $outputs -File | Where-Object { $_.Name -clike 'PC-ANYWHERE-*' -or $_.Name -ceq 'SHA256SUMS.txt' } | Select-Object FullName,Length
