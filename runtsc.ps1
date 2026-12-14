$tsc = "C:\Mastermind\ChezaDM\mobile\node_modules\typescript\bin\tsc"
$proj = "C:\Mastermind\ChezaDM\mobile\tsconfig.json"
$out = node $tsc --noEmit --project $proj 2>&1
$out | Out-File -FilePath "C:\Mastermind\ChezaDM\tsc-out.txt" -Encoding utf8
exit $LASTEXITCODE
