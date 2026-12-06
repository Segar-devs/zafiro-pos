Add-Type -AssemblyName System.Drawing

$dir = "C:\Users\Direccion Ejecutiva\dev\pos-app\marketing\iconos"
$res = "C:\Users\Direccion Ejecutiva\dev\pos-app\android\app\src\main\res"

$fgSrc = [System.Drawing.Image]::FromFile((Join-Path $dir "capa-frente.png"))
$bgSrc = [System.Drawing.Image]::FromFile((Join-Path $dir "capa-fondo.png"))

function New-Canvas($size) {
  return New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}
function New-Graphics($bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  return $g
}

# Frente para el icono clásico (más grande) y para el adaptativo (dentro de la zona segura).
function New-Foreground($fraction) {
  $bmp = New-Canvas 1024
  $g = New-Graphics $bmp
  $tw = [int](1024 * $fraction)
  $th = [int]($fgSrc.Height * $tw / $fgSrc.Width)
  $g.DrawImage($fgSrc, [int]((1024 - $tw) / 2), [int]((1024 - $th) / 2), $tw, $th)
  $g.Dispose()
  return $bmp
}

$fgLegacy = New-Foreground 0.66
$fgAdaptive = New-Foreground 0.60

# Monocromo a partir del frente adaptativo
$monoSq = New-Canvas 1024
$g = New-Graphics $monoSq
$g.DrawImage($fgAdaptive, 0, 0, 1024, 1024)
$g.Dispose()
for ($y = 0; $y -lt 1024; $y++) {
  for ($x = 0; $x -lt 1024; $x++) {
    $p = $monoSq.GetPixel($x, $y)
    if ($p.A -gt 0) { $monoSq.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($p.A, 255, 255, 255)) }
  }
}

$bgSq = New-Canvas 1024
$g = New-Graphics $bgSq
$g.DrawImage($bgSrc, 0, 0, 1024, 1024)
$g.Dispose()

function Save-Resized($image, $size, $path) {
  $bmp = New-Canvas $size
  $g = New-Graphics $bmp
  $g.DrawImage($image, 0, 0, $size, $size)
  $g.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

function Save-Round($size, $path) {
  $bmp = New-Canvas $size
  $g = New-Graphics $bmp
  $clip = New-Object System.Drawing.Drawing2D.GraphicsPath
  $clip.AddEllipse(0, 0, $size, $size)
  $g.SetClip($clip)
  $g.DrawImage($bgSq, 0, 0, $size, $size)
  $g.DrawImage($fgLegacy, 0, 0, $size, $size)
  $g.Dispose()
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

$densities = @(
  @{ name = "mdpi"; legacy = 48; adaptive = 108 },
  @{ name = "hdpi"; legacy = 72; adaptive = 162 },
  @{ name = "xhdpi"; legacy = 96; adaptive = 216 },
  @{ name = "xxhdpi"; legacy = 144; adaptive = 324 },
  @{ name = "xxxhdpi"; legacy = 192; adaptive = 432 }
)

foreach ($d in $densities) {
  $folder = Join-Path $res ("mipmap-" + $d.name)
  if (-not (Test-Path $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
  Get-ChildItem $folder -Filter "*.webp" | Remove-Item -Force

  $legacy = New-Canvas $d.legacy
  $g = New-Graphics $legacy
  $g.DrawImage($bgSq, 0, 0, $d.legacy, $d.legacy)
  $g.DrawImage($fgLegacy, 0, 0, $d.legacy, $d.legacy)
  $g.Dispose()
  $legacy.Save((Join-Path $folder "ic_launcher.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $legacy.Dispose()

  Save-Round $d.legacy (Join-Path $folder "ic_launcher_round.png")
  Save-Resized $bgSq $d.adaptive (Join-Path $folder "ic_launcher_background.png")
  Save-Resized $fgAdaptive $d.adaptive (Join-Path $folder "ic_launcher_foreground.png")
  Save-Resized $monoSq $d.adaptive (Join-Path $folder "ic_launcher_monochrome.png")
}

# Vista previa del adaptativo con máscara circular
$mask = New-Canvas 512
$g = New-Graphics $mask
$clip = New-Object System.Drawing.Drawing2D.GraphicsPath
$clip.AddEllipse(0, 0, 512, 512)
$g.SetClip($clip)
$g.DrawImage($bgSq, 0, 0, 512, 512)
$g.DrawImage($fgAdaptive, 0, 0, 512, 512)
$g.Dispose()
$mask.Save((Join-Path $dir "preview-adaptativo.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$mask.Dispose()

$fgLegacy.Dispose(); $fgAdaptive.Dispose(); $monoSq.Dispose(); $bgSq.Dispose()
$fgSrc.Dispose(); $bgSrc.Dispose()
"listo"
