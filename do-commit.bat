@echo off
git -C c:\Mastermind\ChezaDM commit -m "feat(mobile): phase 3 full UI - chat room, settings, drawer, tip modal, theme context" > c:\Mastermind\ChezaDM\git-commit.txt 2>&1
if %ERRORLEVEL%==0 (echo COMMIT_OK >> c:\Mastermind\ChezaDM\git-commit.txt) else (echo COMMIT_FAIL >> c:\Mastermind\ChezaDM\git-commit.txt)
git -C c:\Mastermind\ChezaDM log --oneline -1 >> c:\Mastermind\ChezaDM\git-commit.txt 2>&1
