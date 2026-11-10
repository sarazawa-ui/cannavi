# Node が無い環境向けの静的ファイルサーバー (PowerShell 版 / serve.js と同等)
$ErrorActionPreference = 'Stop'
$Port = 3000
$Root = (Resolve-Path $PSScriptRoot).Path

$Mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.gif'  = 'image/gif'
  '.svg'  = 'image/svg+xml'
  '.ico'  = 'image/x-icon'
  '.mp4'  = 'video/mp4'
  '.woff' = 'font/woff'
  '.woff2'= 'font/woff2'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Server running at http://localhost:$Port"

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
  } catch { break }

  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $url = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
    if ($url -eq '/') { $url = '/index.html' }
    $rel = $url.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
    $filePath = [System.IO.Path]::GetFullPath((Join-Path $Root $rel))

    if (-not $filePath.StartsWith($Root)) {
      $res.StatusCode = 403
      $body = [System.Text.Encoding]::UTF8.GetBytes('Forbidden')
      $res.OutputStream.Write($body, 0, $body.Length)
    } elseif (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
      $res.StatusCode = 404
      $body = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
      $res.OutputStream.Write($body, 0, $body.Length)
    } else {
      $ext = [System.IO.Path]::GetExtension($filePath).ToLower()
      $type = $Mime[$ext]
      if (-not $type) { $type = 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($filePath)

      $res.ContentType = $type
      $res.Headers['Cache-Control'] = 'no-store, no-cache, must-revalidate'
      $res.Headers['Pragma'] = 'no-cache'
      $res.Headers['Accept-Ranges'] = 'bytes'

      $range = $req.Headers['Range']
      if ($range -and $range -match 'bytes=(\d*)-(\d*)') {
        $start = if ($matches[1] -ne '') { [int64]$matches[1] } else { 0 }
        $end   = if ($matches[2] -ne '') { [int64]$matches[2] } else { $bytes.Length - 1 }
        if ($end -ge $bytes.Length) { $end = $bytes.Length - 1 }
        $len = $end - $start + 1
        $res.StatusCode = 206
        $res.Headers['Content-Range'] = "bytes $start-$end/$($bytes.Length)"
        $res.ContentLength64 = $len
        if ($req.HttpMethod -ne "HEAD") { $res.OutputStream.Write($bytes, [int]$start, [int]$len) }
      } else {
        $res.StatusCode = 200
        $res.ContentLength64 = $bytes.Length
        if ($req.HttpMethod -ne "HEAD") { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      }
    }
  } catch {
    Write-Host ("error: " + $_.Exception.Message)
  } finally {
    try { $res.OutputStream.Close() } catch {}
  }
}
