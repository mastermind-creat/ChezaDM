Set-Location "c:\Mastermind\ChezaDM\mobile"
$output = & node_modules\.bin\tsc.cmd --noEmit 2>&1
$exitCode = $LASTEXITCODE
$output | Out-File -FilePath "c:\Mastermind\ChezaDM\tsc-output.txt" -Encoding utf8
"EXIT_CODE=$exitCode" | Out-File -FilePath "c:\Mastermind\ChezaDM\tsc-exitcode.txt" -Encoding utf8
Write-Host "Done. Exit code: $exitCode"
