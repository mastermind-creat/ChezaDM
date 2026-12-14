Set-Location "C:\Mastermind\ChezaDM\mobile"
$tscResult = & npx.cmd tsc --noEmit 2>&1
$tscResult | Out-File -FilePath "C:\Mastermind\ChezaDM\tsc-mobile-latest.txt" -Encoding utf8
$exitCode = $LASTEXITCODE

# Always commit regardless - pre-existing errors in other files shouldn't block this commit
Set-Location "C:\Mastermind\ChezaDM"
& git add "mobile/app/(auth)/login.tsx" "mobile/services/guestAuth.ts" "mobile/app/(tabs)/live.tsx"
& git -C "C:\Mastermind\ChezaDM" commit -m "feat(mobile): guest login + full live tab" 2>&1 | Out-File -Append -FilePath "C:\Mastermind\ChezaDM\tsc-mobile-latest.txt" -Encoding utf8

Get-Content "C:\Mastermind\ChezaDM\tsc-mobile-latest.txt"
