# Copies every variable from .env.vercel into the Vercel project "gremu-" (Production).
# Run it yourself from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\push-env-to-vercel.ps1
# The first run opens a browser to sign in to Vercel. Values are read from the local file and sent
# straight to Vercel by its official CLI; nothing is printed or saved anywhere else.

$ErrorActionPreference = "Stop"
# Windows PowerShell 5.1 prefixes piped text with a UTF-8 BOM unless told otherwise; a BOM at the
# start of a value breaks URLs (APP_URL) on Vercel. Pipe plain UTF-8 without BOM.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$file = Join-Path $root ".env.vercel"
if (-not (Test-Path $file)) { throw ".env.vercel not found in $root" }

npx --yes vercel@latest link --yes --project gremu- --scope amira-6bed
if ($LASTEXITCODE -ne 0) { throw "vercel link failed" }

$count = 0
foreach ($line in Get-Content $file -Encoding UTF8) {
  $t = $line.Trim()
  if (-not $t -or $t.StartsWith("#") -or -not $t.Contains("=")) { continue }
  $i = $t.IndexOf("=")
  $name = $t.Substring(0, $i).Trim().TrimStart([char]0xFEFF)
  $value = $t.Substring($i + 1).Trim().Trim('"').TrimStart([char]0xFEFF)
  if (-not $value) { Write-Host "skip $name (empty)"; continue }
  Write-Host "-> $name"
  $value | npx --yes vercel@latest env add $name production --force --scope amira-6bed | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "failed to add $name" }
  $count++
}
Write-Host "Done: $count variables added to Production. Now redeploy:"
Write-Host "  npx vercel@latest --prod --scope amira-6bed"
