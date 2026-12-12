# Builds dist\PrismaSkySetup.msi on Windows.
# Needs: Node.js 22 with npm, and the .NET SDK 8+ (for the WiX Toolset, which this installs).
# Run from the repository root:  powershell -ExecutionPolicy Bypass -File windows\build.ps1 [-Version 1.2.3]
param([string]$Version = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $Version) { $Version = (Get-Content package.json -Raw | ConvertFrom-Json).version }
$nodeVersion = (node -v).Trim()             # bundle the same Node.js the build uses
$winswVersion = 'v2.12.0'
$wixVersion = '5.0.2'
Write-Host "Building Prisma Sky $Version for Windows (Node.js $nodeVersion)"

if (-not (Test-Path build\app\node_modules)) {
  Remove-Item -Recurse -Force build -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force build\app, build\node | Out-Null

  # 1. The app, with its packages for Windows (sharp downloads its Windows build here)
  Copy-Item -Recurse server, public build\app\
  Copy-Item package.json, package-lock.json, LICENSE build\app\
  Push-Location build\app
  npm ci --omit=dev --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
  Pop-Location

  # 2. Node.js itself (just node.exe)
  $zip = "node-$nodeVersion-win-x64.zip"
  Invoke-WebRequest "https://nodejs.org/dist/$nodeVersion/$zip" -OutFile "build\$zip"
  Expand-Archive "build\$zip" -DestinationPath build\nodezip
  Copy-Item "build\nodezip\node-$nodeVersion-win-x64\node.exe" build\node\
  Copy-Item "build\nodezip\node-$nodeVersion-win-x64\LICENSE" build\node\LICENSE.txt
  Remove-Item -Recurse -Force build\nodezip, "build\$zip"

  # 3. WinSW runs node.exe as a Windows service
  Invoke-WebRequest "https://github.com/winsw/winsw/releases/download/$winswVersion/WinSW-x64.exe" -OutFile build\PrismaSkyService.exe

  # 4. Check the bundled Node.js can load everything, including sharp's Windows build
  & build\node\node.exe -e "require('./build/app/node_modules/sharp'); require('./build/app/node_modules/express'); console.log('packages OK')"
  if ($LASTEXITCODE -ne 0) { throw 'bundled packages failed to load' }
}

# 5. The MSI (WiX Toolset 5)
if (-not (Get-Command wix -ErrorAction SilentlyContinue)) {
  dotnet tool install --global wix --version $wixVersion
  $env:PATH += ";$env:USERPROFILE\.dotnet\tools"
}
wix extension add -g "WixToolset.UI.wixext/$wixVersion" | Out-Null
wix extension add -g "WixToolset.Util.wixext/$wixVersion" | Out-Null
New-Item -ItemType Directory -Force dist | Out-Null
$out = "dist\PrismaSkySetup.msi"
wix build windows\prisma-sky.wxs -arch x64 -ext WixToolset.UI.wixext -ext WixToolset.Util.wixext `
  -d "Version=$Version" -bindpath "$root\windows" -bindpath "app=$root\build\app" -bindpath "node=$root\build\node" -bindpath "build=$root\build" -o $out
if ($LASTEXITCODE -ne 0) { throw 'WiX build failed' }
Get-Item $out | Format-List Name, Length
