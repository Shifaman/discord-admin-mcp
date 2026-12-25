@echo off
chcp 65001 >nul
title Discord bot - Welcome
cd /d "%~dp0"
node src\welcome.js
pause
