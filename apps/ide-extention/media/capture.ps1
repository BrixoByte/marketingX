param([string]$outPath, [string]$mode = "fullscreen")
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
$x = 0; $y = 0; $w = 0; $h = 0
if ($mode -eq "window") {
  $hwnd = [Win32]::GetForegroundWindow()
  $rect = New-Object Win32+RECT
  [void][Win32]::GetWindowRect($hwnd, [ref]$rect)
  $x = $rect.Left; $y = $rect.Top
  $w = $rect.Right - $rect.Left; $h = $rect.Bottom - $rect.Top
  if ($w -lt 50 -or $h -lt 50) { Write-Error "foreground window too small or missing"; exit 1 }
} else {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $x = $bounds.X; $y = $bounds.Y; $w = $bounds.Width; $h = $bounds.Height
}
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$size = New-Object System.Drawing.Size $w, $h
$g.CopyFromScreen($x, $y, 0, 0, $size)
$bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
# perceptual hash: 8x8 grayscale average-hash (dedupe signal, not identity)
$small = New-Object System.Drawing.Bitmap 8, 8
$g2 = [System.Drawing.Graphics]::FromImage($small)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g2.DrawImage($bmp, 0, 0, 8, 8)
$sum = 0.0
$vals = @()
for ($yy = 0; $yy -lt 8; $yy++) {
  for ($xx = 0; $xx -lt 8; $xx++) {
    $px = $small.GetPixel($xx, $yy)
    $b = ($px.R + $px.G + $px.B) / 3.0
    $vals += $b
    $sum += $b
  }
}
$avg = $sum / 64.0
$bits = ""
foreach ($v in $vals) { if ($v -ge $avg) { $bits += "1" } else { $bits += "0" } }
$hex = ""
for ($i = 0; $i -lt 64; $i += 4) {
  $nibble = [Convert]::ToInt32($bits.Substring($i, 4), 2)
  $hex += $nibble.ToString("x")
}
$g2.Dispose(); $small.Dispose(); $g.Dispose(); $bmp.Dispose()
Write-Output ($w.ToString() + "x" + $h.ToString() + "|" + $hex)
