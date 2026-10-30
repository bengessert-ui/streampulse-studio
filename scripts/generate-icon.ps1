Add-Type -AssemblyName System.Drawing

$bmp = New-Object System.Drawing.Bitmap(512, 512)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

# Transparent base
$g.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))

# Squircle Background with Linear Gradient
$rect = New-Object System.Drawing.Rectangle(16, 16, 480, 480)
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, [System.Drawing.Color]::FromArgb(255, 145, 70, 255), [System.Drawing.Color]::FromArgb(255, 0, 245, 212), 45.0)

# Rounded rectangle path
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$r = 110
$path.AddArc(16, 16, $r, $r, 180, 90)
$path.AddArc(496 - $r, 16, $r, $r, 270, 90)
$path.AddArc(496 - $r, 496 - $r, $r, $r, 0, 90)
$path.AddArc(16, 496 - $r, $r, $r, 90, 90)
$path.CloseFigure()

$g.FillPath($brush, $path)

# Subtle inner neon stroke
$borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(180, 255, 255, 255), 6)
$g.DrawPath($borderPen, $path)

# Glowing Audio Waveform / Pulse bars in center
$whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 255, 255, 255))
$cyanBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 240, 255, 255))

$bars = @(
  @{x=105; y=210; w=26; h=92},
  @{x=147; y=165; w=26; h=182},
  @{x=189; y=120; w=26; h=272},
  @{x=231; y=85;  w=26; h=342},
  @{x=273; y=135; w=26; h=242},
  @{x=315; y=105; w=26; h=302},
  @{x=357; y=175; w=26; h=162},
  @{x=399; y=220; w=26; h=72}
)

foreach ($b in $bars) {
  $barPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $barPath.AddArc($b.x, $b.y, $b.w, $b.w, 180, 180)
  $barPath.AddArc($b.x, ($b.y + $b.h - $b.w), $b.w, $b.w, 0, 180)
  $barPath.CloseFigure()
  $g.FillPath($whiteBrush, $barPath)
}

$bmp.Save('public/icon.png', [System.Drawing.Imaging.ImageFormat]::Png)

# Save 256x256 for build/icon.ico
$bmp256 = New-Object System.Drawing.Bitmap($bmp, 256, 256)
$icon = [System.Drawing.Icon]::FromHandle($bmp256.GetHicon())
$fs = New-Object System.IO.FileStream('build/icon.ico', [System.IO.FileMode]::Create)
$icon.Save($fs)
$fs.Close()

Write-Output "Successfully generated StreamPulse public/icon.png and build/icon.ico!"
