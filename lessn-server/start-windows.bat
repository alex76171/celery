@echo off
title Lessn Class Server
where node >/dev/null 2>/dev/null || (echo Please install Node.js 22 or newer from https://nodejs.org & pause & exit /b)
node "%~dp0server.js"
pause
