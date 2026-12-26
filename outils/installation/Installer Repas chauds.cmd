@echo off
chcp 65001 >nul
if not exist "%~dp0fichiers\installer.ps1" goto extraire
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fichiers\installer.ps1"
if errorlevel 1 pause
exit /b
:extraire
echo.
echo   Le dossier est encore ferme (zip).
echo   Clic droit sur le fichier zip, puis "Extraire tout", puis recommence.
echo.
pause
