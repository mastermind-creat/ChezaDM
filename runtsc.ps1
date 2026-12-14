Set-Location "c:\Mastermind\ChezaDM\mobile"
$proc = Start-Process -FilePath "node" `
  -ArgumentList @("node_modules\typescript\bin\tsc", "--noEmit") `
  -WorkingDirectory "c:\Mastermind\ChezaDM\mobile" `
  -Wait -NoNewWindow `
  -RedirectStandardOutput "c:\Mastermind\ChezaDM\tsc_out2.txt" `
  -RedirectStandardError "c:\Mastermind\ChezaDM\tsc_err2.txt" `
  -PassThru
Write-Host "Exit code: $($proc.ExitCode)"
Get-Content "c:\Mastermind\ChezaDM\tsc_out2.txt"
Get-Content "c:\Mastermind\ChezaDM\tsc_err2.txt"
