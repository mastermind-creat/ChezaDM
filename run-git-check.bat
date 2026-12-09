@echo off
cd /d "c:\Mastermind\ChezaDM"
git show --stat HEAD > "c:\Mastermind\ChezaDM\git-check.txt" 2>&1
echo --- >> "c:\Mastermind\ChezaDM\git-check.txt"
git log --oneline -3 >> "c:\Mastermind\ChezaDM\git-check.txt" 2>&1
