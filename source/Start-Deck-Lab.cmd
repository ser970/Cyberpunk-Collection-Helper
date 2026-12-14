@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or later is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
echo Choom Deck Lab: http://127.0.0.1:4173
echo Keep this window open while using the app. Press Ctrl+C to stop.
node server.mjs
pause
