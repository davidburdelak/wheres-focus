@echo off
title wheres-focus
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Install the LTS version from https://nodejs.org and open this file again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing, this happens only once...
  call npm install --omit=dev
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

node bin\wheres-focus.js
pause
