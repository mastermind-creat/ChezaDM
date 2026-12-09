@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
npx.cmd tsc --noEmit 2>&1 1> tsc-out2.txt
echo exitcode=%ERRORLEVEL% > tsc-exit2.txt
