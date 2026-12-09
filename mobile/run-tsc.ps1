$output = & npx.cmd tsc --noEmit 2>&1
$exitCode = $LASTEXITCODE
$output | Out-File -FilePath "tsc-output.txt" -Encoding utf8
[System.IO.File]::WriteAllText("tsc-exitcode.txt", "$exitCode")
