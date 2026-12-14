@echo off
cd /d "C:\Mastermind\ChezaDM"
git add mobile/ > "C:\Mastermind\ChezaDM\git-out.txt" 2>&1
git diff --staged --stat >> "C:\Mastermind\ChezaDM\git-out.txt" 2>&1
echo DIFF_DONE >> "C:\Mastermind\ChezaDM\git-out.txt"
