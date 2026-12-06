Add-Type -AssemblyName System.Drawing

$dir = "C:\Users\Direccion Ejecutiva\dev\pos-app\marketing\iconos"
$srcPath = Join-Path $dir "icono-grande.png"
$bmp = [System.Drawing.Bitmap]::FromFile($srcPath)
$w = $bmp.Width; $h = $bmp.Height

# Colores del degradado muestreados del propio icono
$c1 = $bmp.GetPixel([int]($w*0.12), [int]($h*0.12))
$c2 = $bmp.GetPixel([int]($w*0.88), [int]($h*0.88))
"gradiente: #$('{0:X2}{1:X2}{2:X2}' -f $c1.R,$c1.G,$c1.B) -> #$('{0:X2}{1:X2}{2:X2}' -f $c2.R,$c2.G,$c2.B)"

# --- Extraer canal alfa por "doradez" ---
$rect = New-Object System.Drawing.Rectangle(0,0,$w,$h)
$data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$stride = $data.Stride
$bytes = New-Object byte[] ($stride * $h)
[System.Runtime.InteropServices.Marshal]::Copy($data.Scan0, $bytes, 0, $bytes.Length)
$bmp.UnlockBits($data)

$fgBytes = New-Object byte[] ($stride * $h)
$monoBytes = New-Object byte[] ($stride * $h)

for ($y = 0; $y -lt $h; $y++) {
  $row = $y * $stride
  for ($x = 0; $x -lt $w; $x++) {
    $i = $row + $x * 4
    $b = [int]$bytes[$i]; $g = [int]$bytes[$i+1]; $r = [int]$bytes[$i+2]
    $maxGB = [Math]::Max($g, $b)
    # "Doradez": el dorado tiene rojo y verde altos y azul bajo.
    $score = [Math]::Min($r, $g) - $b
    $a = [int](($score - 20) * 255 / 60)
    if ($a -lt 0) { $a = 0 }
    if ($a -gt 255) { $a = 255 }
    if ($r -gt 232 -and $g -gt 232 -and $b -gt 232) { $a = 0 }
    if ($b -gt ($r + 30)) { $a = 0 }
    # Dorado plano de la marca (no se conserva el sombreado original).
    $fgBytes[$i] = 36; $fgBytes[$i+1] = 191; $fgBytes[$i+2] = 251; $fgBytes[$i+3] = [byte]$a
    $monoBytes[$i] = 255; $monoBytes[$i+1] = 255; $monoBytes[$i+2] = 255; $monoBytes[$i+3] = [byte]$a
  }
}

function Save-Layer($buffer, $path) {
  $out = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $d = $out.LockBits((New-Object System.Drawing.Rectangle(0,0,$w,$h)), [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  [System.Runtime.InteropServices.Marshal]::Copy($buffer, 0, $d.Scan0, $buffer.Length)
  $out.UnlockBits($d)
  $out.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $out.Dispose()
}

Save-Layer $fgBytes (Join-Path $dir "capa-frente.png")
Save-Layer $monoBytes (Join-Path $dir "capa-mono.png")

# --- Fondo con degradado de la marca ---
$brandA = [System.Drawing.Color]::FromArgb(30, 99, 214)
$brandB = [System.Drawing.Color]::FromArgb(11, 42, 58)
$bg = New-Object System.Drawing.Bitmap(1024, 1024)
$gfx = [System.Drawing.Graphics]::FromImage($bg)
$gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point(0,0)),
  (New-Object System.Drawing.Point(1024,1024)),
  $brandA, $brandB)
$gfx.FillRectangle($brush, 0, 0, 1024, 1024)
$gfx.Dispose()
$bg.Save((Join-Path $dir "capa-fondo.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bg.Dispose()

# --- Vista previa compuesta ---
$prev = New-Object System.Drawing.Bitmap(1024, 1024)
$g = [System.Drawing.Graphics]::FromImage($prev)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$bg2 = [System.Drawing.Image]::FromFile((Join-Path $dir "capa-fondo.png"))
$g.DrawImage($bg2, 0, 0, 1024, 1024)
$fg2 = [System.Drawing.Image]::FromFile((Join-Path $dir "capa-frente.png"))
$tw = [int](1024 * 0.62)
$th = [int]($h * $tw / $w)
$g.DrawImage($fg2, [int]((1024-$tw)/2), [int]((1024-$th)/2), $tw, $th)
$g.Dispose()
$prev.Save((Join-Path $dir "preview-1024.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$prev.Dispose()
$bg2.Dispose(); $fg2.Dispose()

"capas generadas"
