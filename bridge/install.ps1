# Reddie Bridge installer for Windows (EPIC-036).
#   $env:REDDIE_CODE='RD-XXXXXXXX'; irm __REDDIE_SERVER__/local/install.ps1 | iex
#   $env:REDDIE_CODE='update'; irm __REDDIE_SERVER__/local/install.ps1 | iex   (newer bridge, same pairing)
# Installs into %LOCALAPPDATA%\Reddie only (no admin): Node.js 22 if this PC has
# no Node with WebSocket (22.4+, for browser control), the bridge script, and a
# Startup entry for your user. Remove with:
#   & "$env:LOCALAPPDATA\Reddie\uninstall.ps1"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Code = $env:REDDIE_CODE
$Server = '__REDDIE_SERVER__'
$Dir = Join-Path $env:LOCALAPPDATA 'Reddie'
$NodeVer = 'v22.12.0'
if (-not $Code) { Write-Host 'Kode pairing belum ada. Salin perintah lengkap dari halaman Local Connection di console.'; return }
if ($Code -eq 'update' -and -not (Test-Path "$Dir\config.json")) { Write-Host 'Reddie Bridge belum terpasang di PC ini. Buat kode pairing di halaman Local Connection.'; return }
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$env:REDDIE_HOME = $Dir

$Node = $null
$found = Get-Command node -ErrorAction SilentlyContinue
if ($found) {
  try { & $found.Source -e "process.exit(typeof WebSocket === 'function' ? 0 : 1)" 2>$null; $ok = ($LASTEXITCODE -eq 0) } catch { $ok = $false }
  if ($ok) { $Node = $found.Source }
}
if (-not $Node -and (Test-Path "$Dir\node\node.exe")) { $Node = "$Dir\node\node.exe" }
if (-not $Node) {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $file = "node-$NodeVer-win-$arch.zip"
  Write-Host "› mengunduh Node.js $NodeVer ($arch) ke $Dir\node"
  Invoke-WebRequest "https://nodejs.org/dist/$NodeVer/$file" -OutFile "$Dir\$file" -UseBasicParsing
  $sums = (Invoke-WebRequest "https://nodejs.org/dist/$NodeVer/SHASUMS256.txt" -UseBasicParsing).Content
  $want = ($sums -split "`n" | Where-Object { $_ -match " $([regex]::Escape($file))$" }) -replace ' .*$', ''
  $got = (Get-FileHash "$Dir\$file" -Algorithm SHA256).Hash.ToLower()
  if (-not $want -or $want.Trim() -ne $got) { Remove-Item "$Dir\$file"; throw 'Checksum Node.js tidak cocok. Instalasi dibatalkan.' }
  if (Test-Path "$Dir\node") { Remove-Item -Recurse -Force "$Dir\node" }
  Expand-Archive "$Dir\$file" -DestinationPath $Dir -Force
  Rename-Item (Join-Path $Dir ($file -replace '\.zip$', '')) 'node'
  Remove-Item "$Dir\$file"
  $Node = "$Dir\node\node.exe"
}
Write-Host "› Node.js: $(& $Node -v)"

Write-Host '› mengunduh Reddie Bridge'
Invoke-WebRequest "$Server/local/bridge.js" -OutFile "$Dir\reddie-bridge.js" -UseBasicParsing

if (Test-Path "$Dir\bridge.pid") { try { Stop-Process -Id ([int](Get-Content "$Dir\bridge.pid")) -Force } catch {} ; Remove-Item "$Dir\bridge.pid" -ErrorAction SilentlyContinue }
if ($Code -eq 'update') {
  Write-Host '› memperbarui Reddie Bridge (pairing tetap)'
} else {
  Write-Host "› memasangkan PC dengan kode $Code"
  & $Node "$Dir\reddie-bridge.js" pair $Code
  if ($LASTEXITCODE -ne 0) { throw 'Pairing gagal. Buat kode baru di console lalu coba lagi.' }
}

# Auto-start: a hidden launcher in the user's Startup folder.
$vbs = Join-Path $Dir 'start-bridge.vbs'
@"
Set sh = CreateObject("WScript.Shell")
sh.Environment("PROCESS")("REDDIE_HOME") = "$Dir"
sh.Run "cmd /c """"$Node"" ""$Dir\reddie-bridge.js"" run >> ""$Dir\bridge.log"" 2>&1""", 0, False
"@ | Set-Content -Encoding ASCII $vbs
$startup = [Environment]::GetFolderPath('Startup')
Copy-Item $vbs (Join-Path $startup 'Reddie Bridge.vbs') -Force

@"
`$d = '$Dir'
if (Test-Path "`$d\bridge.pid") { try { Stop-Process -Id ([int](Get-Content "`$d\bridge.pid")) -Force } catch {} }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) 'Reddie Bridge.vbs') -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force `$d
Write-Host 'Reddie Bridge dihapus dari PC ini.'
"@ | Set-Content -Encoding UTF8 (Join-Path $Dir 'uninstall.ps1')

Start-Process wscript.exe -ArgumentList "`"$vbs`"" -WindowStyle Hidden
Write-Host ''
Write-Host '✓ Selesai. Buka lagi halaman Local Connection di console: PC ini akan tampil online.'
