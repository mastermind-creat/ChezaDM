@echo off
cd /d C:\Mastermind\ChezaDM\mobile
node_modules\.bin\tsc.cmd --noEmit --project tsconfig.json > tsc_output.txt 2>&1
echo EXIT_CODE=%ERRORLEVEL% >> tsc_output.txt
