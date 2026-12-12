<#
.SYNOPSIS
  Copies SumatraPDF (used for silent printing) into the desktop app's bundle
  resources, so the Windows installer ships it and shops need no extra install.

.DESCRIPTION
  Uses the SumatraPDF installed on this PC (install it once with
  `winget install SumatraPDF.SumatraPDF`). The binaries are not committed to
  git; run this before `npm run build:desktop` on Windows.

  SumatraPDF is GPLv3 software by Krzysztof Kowalczyk and contributors, shipped
  unmodified alongside PrintMonk Desk (an aggregate, not a combined work). Its
  licence notice is in apps/desktop/src-tauri/resources/sumatra/.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dest = Join-Path $root 'apps\desktop\src-tauri\resources\sumatra'

$candidates = @(
    (Join-Path $env:LOCALAPPDATA 'SumatraPDF'),
    (Join-Path $env:ProgramFiles 'SumatraPDF')
)
$src = $candidates | Where-Object { Test-Path (Join-Path $_ 'SumatraPDF.exe') } | Select-Object -First 1
if (-not $src) { throw 'SumatraPDF is not installed. Run: winget install SumatraPDF.SumatraPDF' }

New-Item -ItemType Directory -Force $dest | Out-Null
foreach ($f in 'SumatraPDF.exe', 'libmupdf.dll') {
    $from = Join-Path $src $f
    if (-not (Test-Path $from)) { throw "$from not found" }
    Copy-Item $from (Join-Path $dest $f) -Force
}
$v = (Get-Item (Join-Path $dest 'SumatraPDF.exe')).VersionInfo.ProductVersion
Write-Host "SumatraPDF $v copied to $dest"
# The licence notice names the exact version and its source tag (GPL: the
# corresponding source must match what we ship). Stop if they drift apart.
$pinned = '3.6.1'
if (-not $v.StartsWith($pinned)) {
    throw "Bundled SumatraPDF is $v but LICENSE-SumatraPDF.txt names $pinned. Update the notice (version + source tag) before releasing."
}
$hash = (Get-FileHash (Join-Path $dest 'SumatraPDF.exe') -Algorithm SHA256).Hash
Write-Host "SHA-256 SumatraPDF.exe: $hash (record it in the release notes)"
