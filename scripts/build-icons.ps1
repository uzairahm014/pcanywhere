Add-Type -AssemblyName System.Drawing

function New-RoundedRectangle([single]$X,[single]$Y,[single]$Width,[single]$Height,[single]$Radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $Radius * 2
  $path.AddArc($X,$Y,$diameter,$diameter,180,90)
  $path.AddArc(($X+$Width-$diameter),$Y,$diameter,$diameter,270,90)
  $path.AddArc(($X+$Width-$diameter),($Y+$Height-$diameter),$diameter,$diameter,0,90)
  $path.AddArc($X,($Y+$Height-$diameter),$diameter,$diameter,90,90)
  $path.CloseFigure()
  return $path
}

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$bitmap = New-Object System.Drawing.Bitmap(512,512,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.Clear([System.Drawing.Color]::FromArgb(8,11,18))

$tile = New-RoundedRectangle 32 32 448 448 110
$tileBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Rectangle(32,32,448,448)),
  ([System.Drawing.Color]::FromArgb(24,41,58)),
  ([System.Drawing.Color]::FromArgb(16,21,36)),
  42
)
$graphics.FillPath($tileBrush,$tile)

$networkBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Rectangle(112,126,288,260)),
  ([System.Drawing.Color]::FromArgb(118,228,209)),
  ([System.Drawing.Color]::FromArgb(89,133,255)),
  38
)
$networkPen = New-Object System.Drawing.Pen($networkBrush,21)
$networkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$networkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$first = New-Object System.Drawing.Drawing2D.GraphicsPath
$first.AddBezier(122,260,122,198,170,150,235,150)
$first.AddLine(235,150,268,150)
$graphics.DrawPath($networkPen,$first)
$second = New-Object System.Drawing.Drawing2D.GraphicsPath
$second.AddBezier(390,244,390,307,342,354,277,354)
$second.AddLine(277,354,244,354)
$graphics.DrawPath($networkPen,$second)

$centerPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(236,247,255),17)
$centerPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$centerPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
$graphics.DrawLine($centerPen,202,259,310,259)
$graphics.FillEllipse((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(118,228,209))),105,243,34,34)
$graphics.FillEllipse((New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(127,157,255))),373,227,34,34)

foreach ($item in @(@{Name='icon-512.png';Size=512},@{Name='icon-192.png';Size=192},@{Name='apple-touch-icon.png';Size=180})) {
  $target = Join-Path $root "public\$($item.Name)"
  if ($item.Size -eq 512) { $bitmap.Save($target,[System.Drawing.Imaging.ImageFormat]::Png); continue }
  $small = New-Object System.Drawing.Bitmap($item.Size,$item.Size,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($small)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($bitmap,0,0,$item.Size,$item.Size)
  $small.Save($target,[System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $small.Dispose()
}

$iconSizes = @(16,32,48,64,128,256)
$iconPixels = foreach ($size in $iconSizes) {
  $iconBitmap = New-Object System.Drawing.Bitmap($size,$size,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $iconGraphics = [System.Drawing.Graphics]::FromImage($iconBitmap)
  $iconGraphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $iconGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $iconGraphics.DrawImage($bitmap,0,0,$size,$size)
  $memory = New-Object System.IO.MemoryStream
  $iconBitmap.Save($memory,[System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $memory.ToArray()
  $memory.Dispose(); $iconGraphics.Dispose(); $iconBitmap.Dispose()
  ,$bytes
}
$icoStream = New-Object System.IO.MemoryStream
$icoWriter = New-Object System.IO.BinaryWriter($icoStream)
$icoWriter.Write([UInt16]0); $icoWriter.Write([UInt16]1); $icoWriter.Write([UInt16]$iconSizes.Count)
$offset = 6 + (16 * $iconSizes.Count)
for ($index=0; $index -lt $iconSizes.Count; $index++) {
  $size = $iconSizes[$index]
  $bytes = $iconPixels[$index]
  $dimension = if ($size -eq 256) { [byte]0 } else { [byte]$size }
  $icoWriter.Write($dimension); $icoWriter.Write($dimension); $icoWriter.Write([byte]0); $icoWriter.Write([byte]0)
  $icoWriter.Write([UInt16]1); $icoWriter.Write([UInt16]32); $icoWriter.Write([UInt32]$bytes.Length); $icoWriter.Write([UInt32]$offset)
  $offset += $bytes.Length
}
foreach ($bytes in $iconPixels) { $icoWriter.Write([byte[]]$bytes) }
$icoWriter.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $root 'public\icon.ico'),$icoStream.ToArray())
$icoWriter.Dispose(); $icoStream.Dispose()

$graphics.Dispose(); $bitmap.Dispose(); $tile.Dispose(); $tileBrush.Dispose(); $networkBrush.Dispose(); $networkPen.Dispose(); $first.Dispose(); $second.Dispose(); $centerPen.Dispose()
Copy-Item -LiteralPath (Join-Path $root 'public\icon.svg') -Destination (Join-Path $root 'icon.svg') -Force
Write-Host 'Generated matching PC Anywhere PWA icons and Windows installer icon.'
