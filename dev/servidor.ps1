# Nuevo (rama folio-ideas): servidor local mínimo para PlotPot, adaptado del de Folio.
# Sirve la carpeta del repo (la de arriba de dev/) en http://localhost:8000
# sin instalar nada: usa HttpListener, que viene con Windows.
param([int]$Port = 8000, [switch]$NoBrowser)
$root = [IO.Path]::GetFullPath((Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..'))
$types = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8';
  '.md'='text/markdown; charset=utf-8'; '.json'='application/json'; '.xml'='application/xml'; '.png'='image/png';
  '.jpg'='image/jpeg'; '.jpeg'='image/jpeg'; '.gif'='image/gif'; '.webp'='image/webp'; '.svg'='image/svg+xml'; '.ico'='image/x-icon' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://localhost:$Port/")
try { $l.Start() } catch { Write-Host "No pude usar el puerto $Port. ¿Ya hay otro PlotPot abierto?" -ForegroundColor Red; exit 1 }
Write-Host ""
Write-Host "  PlotPot está andando en http://localhost:$Port" -ForegroundColor Green
Write-Host "  Para cerrarlo, cerrá esta ventana (o Ctrl+C)."
Write-Host ""
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }
while ($l.IsListening) {
  $c = $l.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
    if ($p -eq '') { $p = 'index.html' }
    $f = [IO.Path]::GetFullPath((Join-Path $root $p))
    if ($f.StartsWith($root) -and (Test-Path $f -PathType Leaf)) {
      $b = [IO.File]::ReadAllBytes($f)
      $e = [IO.Path]::GetExtension($f).ToLower()
      $c.Response.ContentType = $(if ($types[$e]) { $types[$e] } else { 'application/octet-stream' })
      # Sin caché: siempre ves la última versión de lo que editamos.
      $c.Response.Headers.Add('Cache-Control','no-store')
      $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch { $c.Response.StatusCode = 500 }
  $c.Response.Close()
}
