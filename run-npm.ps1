Set-Location "c:\Mastermind\ChezaDM\mobile"
$result = & npm install --legacy-peer-deps 2>&1
$result | Out-File "c:\Mastermind\ChezaDM\npm-out.txt"
$LASTEXITCODE | Out-File "c:\Mastermind\ChezaDM\npm-exit.txt"
