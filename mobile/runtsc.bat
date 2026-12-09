@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
npx.cmd tsc --noEmit > tsc-out.txt 2>&1
echo %ERRORLEVEL% > tsc-exit.txt
