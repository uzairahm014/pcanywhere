$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class PcAnywherePower {
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint SetThreadExecutionState(uint flags);
}
'@

$continuous = [uint32]2147483648
$systemRequired = [uint32]1
while ($true) {
  $onAcPower = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -eq [System.Windows.Forms.PowerLineStatus]::Online
  if ($onAcPower) {
    [void][PcAnywherePower]::SetThreadExecutionState($continuous -bor $systemRequired)
  } else {
    [void][PcAnywherePower]::SetThreadExecutionState($continuous)
  }
  Start-Sleep -Seconds 30
}
