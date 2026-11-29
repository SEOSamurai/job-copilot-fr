# JFA-013 — Enregistre une tâche planifiée Windows qui lance le scan quotidien.
# Le scan tourne hors Claude Code, écrit les nouvelles offres dans data/pipeline.tsv.
# L'alerte est visible dans le dashboard (section "Nouvelles offres").
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-scan.ps1            # tous les jours à 08:00
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-scan.ps1 -At 19:30  # heure personnalisée
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-scan.ps1 -Remove    # supprime la tâche

param(
  [string]$At = "08:00",
  [switch]$Remove
)

$ErrorActionPreference = "Stop"
$TaskName = "JobFinderScan"
$ProjectDir = Split-Path -Parent $PSScriptRoot

if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Tache '$TaskName' supprimee."
  } else {
    Write-Host "Aucune tache '$TaskName' a supprimer."
  }
  return
}

$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) { throw "node introuvable dans le PATH." }

# --triage : pré-note les nouvelles offres après le scan (triage.mjs).
$Action = New-ScheduledTaskAction -Execute $Node -Argument "scan.mjs --triage" -WorkingDirectory $ProjectDir
$Trigger = New-ScheduledTaskTrigger -Daily -At $At
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Description "Scan quotidien des offres - Job Finder Assistant" -Force | Out-Null

Write-Host "Tache '$TaskName' enregistree : node scan.mjs --triage tous les jours a $At"
Write-Host "Repertoire : $ProjectDir"
Write-Host "Verifier   : Get-ScheduledTask -TaskName $TaskName"
