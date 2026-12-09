@echo off
cd /d "c:\Mastermind\ChezaDM\mobile"
echo tsc_start > tsc-status5.txt
node_modules\.bin\tsc --noEmit > tsc-out5.txt 2>&1
echo tsc_exit=%ERRORLEVEL% >> tsc-status5.txt
