# Builds dist\PrismaSkySetup.exe on Windows.
# Needs: Node.js 22 and npm, and Inno Setup 6 (https://jrsoftware.org/isdl.php), or Chocolatey to install it.
# Run from the repository root:  powershell -ExecutionPolicy Bypass -File windows\build.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$nodeVersion = (node -v).Trim()             # bundle the same Node.js the build uses
$winswVersion = 'v2.12.0'
Write-Host "Building Prisma Sky $version for Windows (Node.js $nodeVersion)"

Remove-Item -Recurse -Force build, dist -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force build\app, build\node, dist | Out-Null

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

# 5. The installer
$iscc = (Get-Command iscc -ErrorAction SilentlyContinue).Source
if (-not $iscc) { $iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" }
if (-not (Test-Path $iscc)) {
  Write-Host 'Installing Inno Setup…'
  choco install innosetup -y --no-progress | Out-Null
  $iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
}
& $iscc "/DAppVersion=$version" windows\prisma-sky.iss
if ($LASTEXITCODE -ne 0) { throw 'Inno Setup failed' }
Get-Item dist\PrismaSkySetup.exe | Format-List Name, Length
