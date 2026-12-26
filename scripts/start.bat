@echo off
rem Starts the proxy server and the Cloudflare tunnel for christomags.com.
rem (Tunnel name "proxy" and its settings live in %USERPROFILE%\.cloudflared\config.yml)
set TUNNEL=proxy

cd /d "%~dp0.."

start "Proxy server" cmd /k scripts\run-server.bat

rem give the server a moment to start before opening the tunnel
timeout /t 3 /nobreak >nul

start "Cloudflare tunnel" cmd /k cloudflared tunnel run %TUNNEL%
