<#
.SYNOPSIS
  One-time setup of a Supabase Cloud project for PrintMonk.

.DESCRIPTION
  1. Log in once (opens the browser, no token to copy):
         npx supabase login
  2. Run from the repo root:
         powershell -ExecutionPolicy Bypass -File .\scripts\setup-supabase.ps1 -ProjectRef <ref> -PortalOrigin https://your-portal.example

  It links the project, applies the migrations, generates and sets the Edge
  Function secrets, deploys the three functions and schedules the cleanup
  cron job. Generated secrets are never printed. No database password is
  needed: the CLI uses a temporary login role.

  Run it once per project. Re-running rotates the cleanup secret and
  re-creates the cron job with the new value, so the two always match.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^[a-z0-9]{10,40}$')][string]$ProjectRef,
    [Parameter(Mandatory = $true)][ValidatePattern('^https://[a-z0-9.-]+$')][string]$PortalOrigin
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Invoke-Supabase {
    & npx --yes supabase@latest @args
    if ($LASTEXITCODE -ne 0) { throw "supabase $($args -join ' ') failed" }
}

function New-RandomSecret {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', '')
}

Write-Host "Linking project $ProjectRef..." -ForegroundColor Cyan
Invoke-Supabase link --project-ref $ProjectRef

Write-Host "Applying database migrations..." -ForegroundColor Cyan
Invoke-Supabase db push --remote --yes

Write-Host "Setting Edge Function secrets..." -ForegroundColor Cyan
$cleanup = New-RandomSecret
$envFile = Join-Path ([IO.Path]::GetTempPath()) ("qrprint-secrets-" + [Guid]::NewGuid() + ".env")
try {
    "IP_HASH_SALT=$(New-RandomSecret)`nCLEANUP_SECRET=$cleanup`nPORTAL_ORIGIN=$PortalOrigin" |
        Set-Content -Encoding ascii $envFile
    Invoke-Supabase secrets set --remote --yes --env-file $envFile | Out-Null
} finally {
    Remove-Item -ErrorAction SilentlyContinue $envFile
}

Write-Host "Deploying Edge Functions..." -ForegroundColor Cyan
foreach ($fn in 'create-job', 'submit-job', 'cleanup') {
    Invoke-Supabase functions deploy $fn --remote --yes --no-verify-jwt | Out-Null
    Write-Host "  deployed $fn" -ForegroundColor Green
}

Write-Host "Scheduling the cleanup job..." -ForegroundColor Cyan
$cronSql = (Get-Content -Raw supabase\cron.sql.example).
    Replace('<PROJECT_REF>', $ProjectRef).
    Replace('<CLEANUP_SECRET>', $cleanup)
# Replace any earlier schedule so the job always carries the current secret.
$cronSql = "select cron.unschedule(jobid) from cron.job where jobname = 'qrprint-cleanup';`n" + $cronSql
$cronFile = 'supabase\cron.local.sql'   # git-ignored
Set-Content -Encoding utf8 $cronFile $cronSql
Invoke-Supabase db query --remote --yes -f $cronFile | Out-Null

Write-Host ""
Write-Host "Supabase is ready." -ForegroundColor Green
Write-Host "Portal settings (public values) for Vercel / .env:"
Write-Host "  VITE_SUPABASE_URL = https://$ProjectRef.supabase.co"
Write-Host "  VITE_SUPABASE_ANON_KEY = <Project Settings -> API Keys -> publishable key>"
