@echo off
cd /d "C:\Mastermind\ChezaDM"
git status > "C:\Mastermind\ChezaDM\git-out.txt" 2>&1
echo STATUS_DONE >> "C:\Mastermind\ChezaDM\git-out.txt"
