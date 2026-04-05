@echo off
title Crypto Advisory — dev server
cd /d "%~dp0"

REM Use npm.cmd so this works even when PowerShell blocks npm.ps1 (execution policy).
REM Open browser after a short wait so Vite is listening on port 5173.
start "" cmd /c "timeout /t 4 /nobreak >nul && start http://localhost:5173/"

echo.
echo Starting Vite dev server…
echo Browser will open at http://localhost:5173/
echo Press Ctrl+C here to stop the server.
echo.

npm.cmd run dev

echo.
pause
