@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Repas chauds - essai
node outils\essayer.js --telephone
pause
