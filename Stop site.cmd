@echo off
title Stop site
cd /d "%~dp0"
echo Stopping the site...
node scripts\background.mjs stop
if errorlevel 1 (pause) else (timeout /t 3 >nul)
