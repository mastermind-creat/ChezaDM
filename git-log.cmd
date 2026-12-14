@echo off
cd /d "C:\Mastermind\ChezaDM"
git log --oneline -10 > "C:\Mastermind\ChezaDM\git-log.txt" 2>&1
echo LOG_DONE >> "C:\Mastermind\ChezaDM\git-log.txt"
