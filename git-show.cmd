@echo off
cd /d "C:\Mastermind\ChezaDM"
git show f50e719 --stat > "C:\Mastermind\ChezaDM\git-out.txt" 2>&1
echo SHOW_DONE >> "C:\Mastermind\ChezaDM\git-out.txt"
