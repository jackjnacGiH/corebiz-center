<#
.SYNOPSIS
Hidden background wrapper for daily first-startup supplier catalog sync.

.DESCRIPTION
Waits briefly for network readiness after Windows logon/wake, invokes
`scripts/sync-supplier-local.mjs` with `--daily-once --apply`, and writes
timestamped logs to `output/supplier-sync-logs/sunrise-daily-sync.log`
(with automatic rotation above 5 MB).
#>
[CmdletBinding()]
param(
  [string]$Supplier = "sunrise",
  [string]$RepoRoot = "",
  [int]$BatchSize = 200
)

$ErrorActionPreference = "Stop"
if (-not $RepoRoot) {
  $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw "Node.js ('node') was not found in PATH."
}
$nodeExe = $nodeCmd.Source
$scriptPath = Join-Path $RepoRoot "scripts\sync-supplier-local.mjs"
if (-not (Test-Path $scriptPath)) {
  throw "Sync script not found at: $scriptPath"
}

$logDir = Join-Path $RepoRoot "output\supplier-sync-logs"
if (-not (Test-Path $logDir)) {
  New-Item -ItemType Directory -Path $logDir -Force | Out-Null
}
$logFile = Join-Path $logDir "$Supplier-daily-sync.log"
if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 5MB)) {
  Move-Item -Path $logFile -Destination "$logFile.1" -Force
}

function Write-LogLine([string]$Line) {
  $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss zzz")
  Add-Content -Path $logFile -Value "[$ts] $Line" -Encoding UTF8
}

# Wait up to 30s for DNS/network readiness after startup or wake
$networkReady = $false
for ($attempt = 1; $attempt -le 6; $attempt++) {
  try {
    $null = [System.Net.Dns]::GetHostEntry("sunrise.co.th")
    $networkReady = $true
    break
  } catch {
    Start-Sleep -Seconds 5
  }
}

if (-not $networkReady) {
  Write-LogLine "Network not ready after 30s; skipping this trigger."
  exit 0
}

Set-Location $RepoRoot
$output = & $nodeExe $scriptPath "--supplier=$Supplier" "--apply" "--daily-once" "--batch-size=$BatchSize" 2>&1
$exitCode = $LASTEXITCODE
foreach ($line in $output) {
  Write-LogLine ([string]$line)
}
exit $exitCode
