$ErrorActionPreference = 'Stop'
$bundle = Join-Path $PSScriptRoot 'PC-ANYWHERE-INSTALL-PAYLOAD.zip'
$tempRoot = Join-Path $env:TEMP ('PCAnywhere-Setup-' + [Guid]::NewGuid().ToString('N'))
try {
  if (-not (Test-Path $bundle)) { throw 'The installer payload is missing.' }
  Expand-Archive -LiteralPath $bundle -DestinationPath $tempRoot -Force
  $installer = Join-Path $tempRoot 'Install-PCAnywhere.ps1'
  if (-not (Test-Path $installer)) { throw 'The installer payload could not be opened.' }
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer -PayloadRoot $tempRoot
  if ($LASTEXITCODE -ne 0) { throw 'PC Anywhere setup did not finish successfully.' }
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message,'PC Anywhere setup error',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  exit 1
} finally {
  if (Test-Path $tempRoot) { Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue }
}
