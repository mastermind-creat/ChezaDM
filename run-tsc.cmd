@echo off
cd /d "C:\Mastermind\ChezaDM\mobile"
echo RUNNING > "C:\Mastermind\ChezaDM\tsc-out.txt"
call npx.cmd tsc --noEmit >> "C:\Mastermind\ChezaDM\tsc-out.txt" 2>&1
echo DONE >> "C:\Mastermind\ChezaDM\tsc-out.txt"
