#requires -Version 5.1
<#
    Publiczny podglad gry bez hostingu - Cloudflare Quick Tunnel.

        .\preview.ps1          # uruchamia serwer + tunel i wypisuje adres
        .\preview.ps1 -Open    # to samo, ale od razu otwiera przegladarke
        .\preview.ps1 -Stop    # zatrzymuje tunel i serwer

    Wymaga: Node.js w PATH oraz cloudflared
    (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
    Nie wymaga konta Cloudflare ani zadnego deployu - adres https://*.trycloudflare.com
    dziala tylko dopoki uruchomione sa procesy z tego skryptu.
#>
[CmdletBinding()]
param(
    [switch]$Stop,
    [switch]$Open,
    [int]$Port = 8099
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$state = Join-Path $env:TEMP 'uciekajace-preview'
$serverJs = Join-Path $state 'server.js'
$serverPid = Join-Path $state 'server.pid'
$tunnelPid = Join-Path $state 'tunnel.pid'
$tunnelLog = Join-Path $state 'tunnel.log'

function Stop-Preview {
    $stopped = $false
    foreach ($file in @($tunnelPid, $serverPid)) {
        if (Test-Path $file) {
            $procId = (Get-Content $file -Raw).Trim()
            if ($procId) {
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                $stopped = $true
            }
            Remove-Item $file -Force -ErrorAction SilentlyContinue
        }
    }
    if ($stopped) {
        Write-Host 'Podglad zatrzymany.' -ForegroundColor Yellow
    }
}

if ($Stop) {
    Stop-Preview
    return
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
    throw 'Nie znaleziono Node.js w PATH. Zainstaluj Node.js albo uruchom gre lokalnie z index.html.'
}

$cloudflared = @(
    'C:\Program Files (x86)\cloudflared\cloudflared.exe',
    'C:\Program Files\cloudflared\cloudflared.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $cloudflared) {
    $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
    if ($cmd) { $cloudflared = $cmd.Source }
}

if (-not $cloudflared) {
    throw 'Nie znaleziono cloudflared. Pobierz z https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'
}

# poprzedni podglad (jesli byl) zatrzymujemy, zeby nie kolidowal o port
Stop-Preview

if (-not (Test-Path $state)) {
    New-Item -ItemType Directory -Path $state | Out-Null
}

# maly serwer statyczny - tylko nasluchuje na 127.0.0.1, na swiat wystawia go tunel
$serverSource = @'
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.resolve(process.argv[2]);
const port = Number(process.argv[3] || 8099);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};
http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const target = path.resolve(root, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  if (!target.startsWith(root)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403');
    return;
  }
  fs.readFile(target, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(buf);
  });
}).listen(port, '127.0.0.1', () => console.log('serving ' + root + ' on ' + port));
'@

Set-Content -Path $serverJs -Value $serverSource -Encoding ASCII

$server = Start-Process -FilePath $node `
    -ArgumentList ('"' + $serverJs + '"'), ('"' + $root + '"'), $Port `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $state 'server.log') `
    -RedirectStandardError (Join-Path $state 'server.err') `
    -PassThru
$server.Id | Set-Content $serverPid

$local = $null
for ($i = 0; $i -lt 30 -and -not $local; $i++) {
    try {
        $local = Invoke-WebRequest -Uri ('http://127.0.0.1:' + $Port + '/') -UseBasicParsing -TimeoutSec 3
    } catch {
        Start-Sleep -Milliseconds 300
    }
}

if (-not $local) {
    Stop-Preview
    throw 'Serwer lokalny nie wystartowal - sprawdz ' + (Join-Path $state 'server.err')
}

Remove-Item $tunnelLog -Force -ErrorAction SilentlyContinue

$tunnel = Start-Process -FilePath $cloudflared `
    -ArgumentList 'tunnel', '--url', ('http://127.0.0.1:' + $Port), '--no-autoupdate' `
    -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $state 'tunnel.out') `
    -RedirectStandardError $tunnelLog `
    -PassThru
$tunnel.Id | Set-Content $tunnelPid

$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
    Start-Sleep -Milliseconds 750
    if (Test-Path $tunnelLog) {
        $log = Get-Content $tunnelLog -Raw -ErrorAction SilentlyContinue
        if ($log -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
            $url = $Matches[0]
        }
    }
}

if (-not $url) {
    Stop-Preview
    throw 'Tunel nie zwrocil adresu - sprawdz ' + $tunnelLog
}

Write-Host ''
Write-Host '  Gra jest online:' -ForegroundColor Cyan
Write-Host ('  ' + $url) -ForegroundColor Green
Write-Host ''
Write-Host '  Adres jest tymczasowy - dziala, dopoki procesy nie zostana zatrzymane.' -ForegroundColor DarkGray
Write-Host '  Stop: .\preview.ps1 -Stop' -ForegroundColor DarkGray
Write-Host ''

if ($Open) {
    Start-Process $url
}
