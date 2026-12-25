@echo off
chcp 65001 >nul
title Bot Discord - Bienvenue
cd /d "%~dp0"
node src\welcome.js
pause
