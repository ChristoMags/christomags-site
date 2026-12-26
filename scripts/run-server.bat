@echo off
rem Runs the proxy server and starts it again whenever "Reload site" is pressed in the admin panel.
rem (The admin panel's reload button makes the server exit with code 75; any other exit just stops.)
title Proxy server
cd /d "%~dp0.."
:loop
node server.js
if %errorlevel%==75 (
  echo.
  echo === Reloading the site ===
  echo.
  timeout /t 1 /nobreak >nul
  goto loop
)
echo.
echo Server stopped (exit code %errorlevel%).
