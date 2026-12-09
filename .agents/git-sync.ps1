$ErrorActionPreference = 'Continue'
$repo = "C:\Mastermind\ChezaDM"

Write-Host "=== STEP 1: push origin chore/neon-cutover-prep ==="
& git -C $repo push origin chore/neon-cutover-prep
Write-Host "push exit: $LASTEXITCODE"

Write-Host ""
Write-Host "=== STEP 2: checkout main ==="
& git -C $repo checkout main
Write-Host "checkout main exit: $LASTEXITCODE"

Write-Host ""
Write-Host "=== STEP 3: pull origin main ==="
& git -C $repo pull origin main
Write-Host "pull exit: $LASTEXITCODE"

Write-Host ""
Write-Host "=== STEP 4: checkout chore/neon-cutover-prep ==="
& git -C $repo checkout chore/neon-cutover-prep
Write-Host "checkout branch exit: $LASTEXITCODE"

Write-Host ""
Write-Host "=== STEP 5: log --oneline -5 ==="
& git -C $repo log --oneline -5
Write-Host "log exit: $LASTEXITCODE"
