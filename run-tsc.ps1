Set-Location "C:\Mastermind\ChezaDM\mobile"
"Running TSC..." | Out-File -FilePath "C:\Mastermind\ChezaDM\tsc-out.txt" -Encoding utf8 -Force
& npx.cmd tsc --noEmit 2>&1 | Out-File -FilePath "C:\Mastermind\ChezaDM\tsc-out.txt" -Encoding utf8 -Append
"TSC DONE" | Out-File -FilePath "C:\Mastermind\ChezaDM\tsc-out.txt" -Encoding utf8 -Append
