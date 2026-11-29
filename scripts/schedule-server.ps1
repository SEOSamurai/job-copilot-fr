# JFA-027 — Demarrage automatique du serveur (dashboard + chat) a l'ouverture de session.
# Objectif : personne n'a besoin d'ouvrir un terminal pour utiliser le chat.
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-server.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-server.ps1 -Port 4317
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-server.ps1 -BindHost 0.0.0.0 -Token "<jeton-long>"
#   powershell -ExecutionPolicy Bypass -File scripts\schedule-server.ps1 -Remove
#
# (-BindHost et non -Host : $Host est une variable reservee PowerShell.)
# Sans -BindHost, le serveur n'ecoute que sur 127.0.0.1 (machine locale).
# Avec un -BindHost non-loopback, -Token est OBLIGATOIRE : sinon le serveur
# refuse de demarrer (il exposerait les CV et le pilotage de l'agent au reseau).

param(
  [int]$Port = 4317,
  [string]$BindHost = "127.0.0.1",
  [string]$Token = "",
  [switch]$Remove
)

$ErrorActionPreference = "Stop"
$TaskName = "JobFinderServer"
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

$Loopback = @("127.0.0.1", "localhost", "::1")
if (($Loopback -notcontains $BindHost) -and (-not $Token)) {
  throw "-Token est obligatoire avec -BindHost $BindHost (exposition reseau). Genere un jeton long, ou reste en 127.0.0.1."
}

$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) { throw "node introuvable dans le PATH." }

# La tache lance un PowerShell qui pose les variables d'environnement puis node.
$EnvSetup = "`$env:PORT='$Port'; `$env:JFA_HOST='$BindHost';"
if ($Token) { $EnvSetup += " `$env:JFA_TOKEN='$Token';" }
$Command = "$EnvSetup & '$Node' server.mjs"

$Action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$Command`"" `
  -WorkingDirectory $ProjectDir

# -User est OBLIGATOIRE : sans lui, -AtLogOn vise "n'importe quel utilisateur",
# ce qui exige l'elevation (Register-ScheduledTask -> "Acces refuse", 0x80070005).
# Scope a l'utilisateur courant = installable sans admin, ce qui est tout l'objet
# de JFA-027 (la personne installe seule sur sa machine).
$Me = (whoami).Trim()
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $Me
# Redemarre si le serveur tombe ; pas de limite de duree (c'est un service).
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit (New-TimeSpan -Days 0)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings `
  -Description "Serveur dashboard + chat - Job Finder Assistant" -Force | Out-Null

Write-Host "Tache '$TaskName' enregistree : demarrage a l'ouverture de session de $Me."
Write-Host "Repertoire : $ProjectDir"
Write-Host "Ecoute     : http://${BindHost}:$Port"
if ($Token) {
  Write-Host "Acces      : http://<ip-de-cette-machine>:$Port/chat.html?t=<jeton>  (le jeton est memorise par le navigateur)"
} else {
  Write-Host "Acces      : http://127.0.0.1:$Port/chat.html  (machine locale uniquement)"
}
Write-Host "Demarrer maintenant sans attendre la prochaine session : Start-ScheduledTask -TaskName $TaskName"
Write-Host "Verifier   : Get-ScheduledTask -TaskName $TaskName"
