# JFA-027 — Mise en route sur une machine (clone frais).
# Installe les dependances, chromium (rendu PDF), et verifie les prerequis.
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File scripts\install.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -SkipChromium

param(
  [switch]$SkipChromium
)

$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectDir

Write-Host "== Job Finder Assistant - installation ==" -ForegroundColor Cyan
Write-Host "Repertoire : $ProjectDir"

# 1. Node
$Node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $Node) { throw "node introuvable dans le PATH. Installe Node.js 18+ (https://nodejs.org)." }
$NodeVersion = (& node --version)
Write-Host "[ok] node $NodeVersion ($Node)"

# 2. Dependances npm
if (Test-Path (Join-Path $ProjectDir "package-lock.json")) {
  Write-Host "[..] npm ci"
  & npm ci
} else {
  Write-Host "[..] npm install"
  & npm install
}
if ($LASTEXITCODE -ne 0) { throw "installation des dependances en echec." }
Write-Host "[ok] dependances installees"

# 3. Chromium (obligatoire : chaque PDF est rendu par chromium via Playwright)
if (-not $SkipChromium) {
  Write-Host "[..] npx playwright install chromium (~150 Mo)"
  & npx playwright install chromium
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "Installation de chromium en echec."
    Write-Warning "Cause frequente sous Windows : Smart App Control / antivirus (Avast) bloque le telechargement."
    Write-Warning "Relance en autorisant temporairement, ou installe manuellement, sinon AUCUN PDF ne pourra etre genere."
  } else {
    Write-Host "[ok] chromium installe"
  }
}

# 4. Verification du rendu PDF
Write-Host "[..] verification du rendu PDF"
& node -e "import('playwright').then(async p => { const b = await p.chromium.launch(); await b.close(); console.log('chromium OK'); }).catch(e => { console.error('chromium ERREUR: ' + e.message.split(String.fromCharCode(10))[0]); process.exit(1); })"
if ($LASTEXITCODE -ne 0) { Write-Warning "Le rendu PDF ne fonctionne pas encore (voir ci-dessus)." }

# 5. Credentials Claude (abonnement, zero cle API)
$Creds = Join-Path $env:USERPROFILE ".claude\.credentials.json"
if (Test-Path $Creds) {
  Write-Host "[ok] session Claude presente ($Creds)"
} else {
  Write-Warning "Session Claude absente. Lance 'claude login' : le worker tourne sur l'abonnement, pas sur une cle API."
}

# 6. Cle API residuelle = facturation API au lieu de l'abonnement
foreach ($v in @("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX")) {
  $val = [Environment]::GetEnvironmentVariable($v)
  if ($val) { Write-Warning "$v est definie dans l'environnement. Le worker la retire de son sous-processus, mais mieux vaut la supprimer." }
}

# 7. Tests
Write-Host "[..] npm test"
& npm test
if ($LASTEXITCODE -ne 0) { Write-Warning "Des tests echouent - a regarder avant de deployer." } else { Write-Host "[ok] tests verts" }

Write-Host ""
Write-Host "== Suite ==" -ForegroundColor Cyan
Write-Host "1. Demarrer maintenant      : npm run dashboard    puis ouvrir http://127.0.0.1:4317/chat.html"
Write-Host "2. Demarrage automatique    : powershell -ExecutionPolicy Bypass -File scripts\schedule-server.ps1"
Write-Host "3. Creer un profil          : bouton '+' dans le chat, puis repondre aux questions"
Write-Host "4. Acces depuis une autre machine du reseau (optionnel) :"
Write-Host "   `$env:JFA_HOST='0.0.0.0'; `$env:JFA_TOKEN='<jeton-long>'; npm run dashboard"
Write-Host "   puis ouvrir http://<ip-de-cette-machine>:4317/chat.html?t=<jeton-long>"
