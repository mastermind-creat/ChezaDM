@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
echo starting > tsc-status.txt
node_modules\.bin\tsc --noEmit 2>&1 1> tsc-out3.txt
echo exitcode=%ERRORLEVEL% > tsc-exit3.txt
