@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo Calling uv-powered one-click setup and launcher...
call "%~dp0start_server.bat"
