@echo off
title Business ERP - Voice POS Server
cd /d "%~dp0"
echo Starting Offline-First Voice POS & Business ERP on http://localhost:3000 ...
echo Press Ctrl+C to stop the server.
echo.
set NODE_OPTIONS=--experimental-require-module
npm run dev
pause
