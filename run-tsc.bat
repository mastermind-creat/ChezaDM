@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
npx.cmd tsc --noEmit > "c:\Mastermind\ChezaDM\tsc-out.txt" 2>&1
echo ExitCode=%ERRORLEVEL% >> "c:\Mastermind\ChezaDM\tsc-out.txt"
