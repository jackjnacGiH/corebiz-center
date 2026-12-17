<#
.SYNOPSIS
Registers a hidden daily Windows Scheduled Task (`JNaC-Sunrise-Daily-Morning-Sync`)
to sync Sunrise catalog once per day on first morning startup / logon.

.DESCRIPTION
Reads credentials from `.env.local` (or current environment variables) at runtime inside
`scripts/sync-supplier-local.mjs` — never embeds secrets in the Task Scheduler action.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File .\scripts\register-supplier-sync-task.ps1
#>
[CmdletBinding()]
param(
  [string]$TaskName = "JNaC-Sunrise-Daily-Morning-Sync",
  [string]$Supplier = "sunrise",
  [string]$RepoRoot = "",
  [string]$DailyBackupTime = "08:00"
)

$ErrorActionPreference = "Stop"
if (-not $RepoRoot) {
  $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
}

$runnerPath = Join-Path $RepoRoot "scripts\run-supplier-daily-sync.ps1"
if (-not (Test-Path $runnerPath)) {
  throw "Runner script not found at: $runnerPath"
}

$psExe = (Get-Command powershell.exe -ErrorAction Stop).Source
$psArgs = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runnerPath`" -Supplier $Supplier -RepoRoot `"$RepoRoot`""
$action = New-ScheduledTaskAction -Execute $psExe -Argument $psArgs -WorkingDirectory $RepoRoot

# Trigger 1: First morning logon (60s delay so Wi-Fi/network settles cleanly)
$logonTrigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$logonTrigger.Delay = "PT60S"

# Trigger 2: Daily 08:00 fallback for days when PC wakes from sleep without a fresh logon
# (`--daily-once` guarantees at most 1 sync per day in Asia/Bangkok)
$dailyTrigger = New-ScheduledTaskTrigger -Daily -At $DailyBackupTime

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -Hidden `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1)

# Clean up legacy weekly task name if present
foreach ($oldName in @($TaskName, "JNaC-Sunrise-Weekly-Sync")) {
  $existing = Get-ScheduledTask -TaskName $oldName -ErrorAction SilentlyContinue
  if ($existing) {
    Unregister-ScheduledTask -TaskName $oldName -Confirm:$false
  }
}

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger @($logonTrigger, $dailyTrigger) `
  -Settings $settings `
  -Description "Hidden once-per-day Push/Ingest sync for J-NaC partner supplier ($Supplier) on first morning startup." | Out-Null

Write-Host "Registered scheduled task '$TaskName' -> AtLogOn(+60s) & Daily($DailyBackupTime) with --daily-once (WorkingDir: $RepoRoot)"
