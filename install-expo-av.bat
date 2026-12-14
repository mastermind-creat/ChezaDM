@echo off
cd /d c:\Mastermind\ChezaDM\mobile
npm install expo-av@~15.1.6 --legacy-peer-deps 2>&1
echo EXIT_CODE=%errorlevel%
