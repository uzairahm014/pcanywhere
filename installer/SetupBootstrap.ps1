$ErrorActionPreference = 'Stop'
$bundle = Join-Path $PSScriptRoot 'PC-ANYWHERE-INSTALL-PAYLOAD.zip'
$setupId = [Guid]::NewGuid().ToString('N')
$tempRoot = Join-Path $env:TEMP ('PCAnywhere-Setup-' + $setupId)
$stdoutLog = Join-Path $env:TEMP ('PCAnywhere-setup-' + $setupId + '.stdout.log')
$stderrLog = Join-Path $env:TEMP ('PCAnywhere-setup-' + $setupId + '.stderr.log')
$errorLog = Join-Path $env:TEMP ('PCAnywhere-setup-' + $setupId + '.error.log')
try {
  if (-not (Test-Path $bundle)) { throw 'The installer payload is missing.' }
  Expand-Archive -LiteralPath $bundle -DestinationPath $tempRoot -Force
  $installer = Join-Path $tempRoot 'Install-PCAnywhere.ps1'
  if (-not (Test-Path $installer)) { throw 'The installer payload could not be opened.' }
  $installerArgs = @('-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$installer`"",'-PayloadRoot',"`"$tempRoot`"")
  $installerProcess = Start-Process -FilePath 'powershell.exe' -ArgumentList $installerArgs -WorkingDirectory $tempRoot -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog
  if ($installerProcess.ExitCode -ne 0) {
    $stderr = Get-Content -LiteralPath $stderrLog -Raw -ErrorAction SilentlyContinue
    throw "PC Anywhere setup failed with exit code $($installerProcess.ExitCode). $stderr"
  }
} catch {
  $details = ($_ | Out-String -Width 220)
  $childOutput = @(
    (Get-Content -LiteralPath $stdoutLog -Raw -ErrorAction SilentlyContinue),
    (Get-Content -LiteralPath $stderrLog -Raw -ErrorAction SilentlyContinue)
  ) -join "`r`n"
  @($details,$childOutput) -join "`r`n" | Set-Content -LiteralPath $errorLog -Encoding UTF8
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show("$($_.Exception.Message)`r`n`r`nSetup details: $errorLog",'PC Anywhere setup error',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  exit 1
} finally {
  if (Test-Path $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
}
