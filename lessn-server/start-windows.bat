@echo off
title Lessn Server
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js 22 or newer from https://nodejs.org & start https://nodejs.org & pause & exit /b)
node server\server.js
pause
