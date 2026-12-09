@echo off
cd /d "c:\Mastermind\ChezaDM"
git add .agents/tasks/theme-app-wide-summary.md > "c:\Mastermind\ChezaDM\git2-out.txt" 2>&1
git commit -m "docs: add theme app-wide wiring summary" >> "c:\Mastermind\ChezaDM\git2-out.txt" 2>&1
echo Done >> "c:\Mastermind\ChezaDM\git2-out.txt"
