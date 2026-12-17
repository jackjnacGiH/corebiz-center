<#
.SYNOPSIS
Registers a weekly Windows Scheduled Task (`JNaC-Sunrise-Weekly-Sync`) to run
Push/Ingest supplier catalog sync from a Thailand Windows PC every Monday 00:00 ICT
(= Sunday 24:00 ICT).

.DESCRIPTION
Reads credentials from `.env.local` (or current environment variables) at runtime inside
`scripts/sync-supplier-local.mjs` — never embeds secrets in the Task Scheduler action.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\register-supplier-sync-task.ps1
#>
[CmdletBinding()]
param(
  [string]$TaskName = "JNaC-Sunrise-Weekly-Sync",
  [string]$Supplier = "sunrise",
  [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
)

$ErrorActionPreference = "Stop"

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
$logFile = Join-Path $logDir "sunrise-weekly-sync.log"

$cmdArgs = "/c cd /d `"$RepoRoot`" && `"$nodeExe`" `"$scriptPath`" --supplier=$Supplier --apply >> `"$logFile`" 2>&1"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $cmdArgs -WorkingDirectory $RepoRoot

# Monday 00:00 local time (ICT / Sunday 24:00 ICT)
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At "00:00"
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Weekly Push/Ingest sync for J-NaC partner supplier ($Supplier) every Monday 00:00 ICT." | Out-Null

Write-Host "Registered scheduled task '$TaskName' -> Monday 00:00 ICT (WorkingDir: $RepoRoot)"
