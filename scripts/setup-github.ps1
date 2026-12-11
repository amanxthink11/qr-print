<#
.SYNOPSIS
  One-time setup of the GitHub Actions variables and secrets that deploy
  QR Print (backend -> Supabase Cloud; portal -> Vercel or Hostinger).

.DESCRIPTION
  Run it yourself in a terminal from the repo root:

      powershell -ExecutionPolicy Bypass -File .\scripts\setup-github.ps1

  It asks for the values from your Supabase project, generates the random
  secrets itself, and stores everything in GitHub with the `gh` CLI.
  Passwords and tokens are read hidden and are never printed or written to
  disk. It also writes two git-ignored local files you need later:
    .env                         - for building the desktop app
    supabase\cron.local.sql      - paste into the Supabase SQL editor once
#>
[CmdletBinding()]
param(
    [string]$Repo
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Read-Plain([string]$Prompt, [string]$Default) {
    $suffix = if ($Default) { " [$Default]" } else { '' }
    $v = Read-Host "$Prompt$suffix"
    if (-not $v) { $v = $Default }
    return $v.Trim()
}

function Read-Secret([string]$Prompt) {
    $secure = Read-Host $Prompt -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

function New-RandomSecret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', '')
}

# Sends the value on stdin so it never appears in the process list or history.
function Set-GhValue([string]$Kind, [string]$Name, [string]$Value) {
    if (-not $Value) { throw "$Name is empty" }
    $Value | gh $Kind set $Name --repo $Repo | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "gh $Kind set $Name failed" }
    Write-Host "  set $Kind $Name" -ForegroundColor Green
}

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'GitHub CLI (gh) is not installed: winget install GitHub.cli' }
gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw 'Not logged in to GitHub: run  gh auth login  first' }
if (-not $Repo) { $Repo = (gh repo view --json nameWithOwner --jq .nameWithOwner).Trim() }

Write-Host ""
Write-Host "QR Print deploy setup for $Repo" -ForegroundColor Cyan
Write-Host "Open your Supabase project -> Project Settings -> API (and Data API) to find these values."
Write-Host ""

$url = Read-Plain 'Supabase Project URL (https://xxxx.supabase.co)'
if ($url -notmatch '^https://([a-z0-9]{10,40})\.supabase\.co/?$') { throw "That does not look like https://<ref>.supabase.co" }
$url = $url.TrimEnd('/')
$ref = $Matches[1]
Write-Host "  project ref: $ref"

$anon = Read-Plain 'Anon / publishable key (public, safe to share)'
if ($anon.Length -lt 20) { throw 'Anon key looks too short' }

$portal = Read-Plain 'Portal address (e.g. https://qr-print.vercel.app or your own domain)'
if ($portal -notmatch '^https://[a-z0-9.-]+$') { throw 'Use the bare origin, like https://print.example.com (no trailing path)' }

Write-Host ""
Write-Host "Secrets (typing is hidden):"
$token = Read-Secret 'Supabase personal access token (Account -> Access Tokens, starts with sbp_)'
if ($token -notmatch '^sbp_') { Write-Warning 'Token does not start with sbp_; continuing anyway.' }
$dbPass = Read-Secret 'Supabase database password (chosen when you created the project)'

$salt = New-RandomSecret
$cleanup = New-RandomSecret

Write-Host ""
Write-Host "Saving to GitHub..."
Set-GhValue variable VITE_SUPABASE_URL $url
Set-GhValue variable VITE_SUPABASE_ANON_KEY $anon
Set-GhValue variable SUPABASE_PROJECT_REF $ref
Set-GhValue variable PORTAL_ORIGIN $portal
Set-GhValue secret SUPABASE_ACCESS_TOKEN $token
Set-GhValue secret SUPABASE_DB_PASSWORD $dbPass
Set-GhValue secret IP_HASH_SALT $salt
Set-GhValue secret CLEANUP_SECRET $cleanup

# Local, git-ignored files.
@"
VITE_SUPABASE_URL=$url
VITE_SUPABASE_ANON_KEY=$anon
VITE_PORTAL_URL=$portal
"@ | Set-Content -Encoding utf8 .env

(Get-Content -Raw supabase\cron.sql.example).
    Replace('<PROJECT_REF>', $ref).
    Replace('<CLEANUP_SECRET>', $cleanup) |
    Set-Content -Encoding utf8 supabase\cron.local.sql

Write-Host ""
Write-Host "Done." -ForegroundColor Cyan
Write-Host "  .env written (desktop app build settings)"
Write-Host "  supabase\cron.local.sql written: paste it into Supabase -> SQL Editor -> Run, AFTER the first Supabase deploy"
Write-Host ""
Write-Host "Starting the Supabase deploy..."
gh workflow run deploy-supabase.yml --repo $Repo | Out-Null
Write-Host "Watch it at https://github.com/$Repo/actions"
Write-Host ""
Write-Host "For Vercel, add these two Environment Variables to the project (both are public values):" -ForegroundColor Cyan
Write-Host "  VITE_SUPABASE_URL      = $url"
Write-Host "  VITE_SUPABASE_ANON_KEY = $anon"
