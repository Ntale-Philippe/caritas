@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Repas chauds - essai
start "" http://localhost:8026
node outils\essayer.js
pause
