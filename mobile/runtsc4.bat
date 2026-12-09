@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
node_modules\.bin\tsc --noEmit 2>&1 1> tsc-out4.txt
echo exitcode=%ERRORLEVEL% > tsc-exit4.txt
