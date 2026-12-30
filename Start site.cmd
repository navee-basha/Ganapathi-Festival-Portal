@echo off
title Start site
cd /d "%~dp0"
node scripts\background.mjs start
if errorlevel 1 pause
