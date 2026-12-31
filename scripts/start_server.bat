@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0.."

echo =====================================================
echo   Zotero Bilingual Reflow - 一键本地后端启动器 (uv)
echo =====================================================

set "UV_EXE="
where uv >nul 2>&1
if not errorlevel 1 (
    set "UV_EXE=uv"
) else if exist ".uv\uv.exe" (
    set "UV_EXE=.uv\uv.exe"
) else (
    echo [1/4] 正在自动下载便携版 uv（无需预装 Python）...
    if not exist ".uv" mkdir ".uv"
    powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -UseBasicParsing -Uri 'https://astral.sh/uv/install.ps1' -OutFile '.uv\install.ps1'; $env:UV_INSTALL_DIR=(Resolve-Path '.uv').Path; $env:UV_NO_MODIFY_PATH='1'; & '.uv\install.ps1' } catch { exit 1 }"
    if exist ".uv\uv.exe" set "UV_EXE=.uv\uv.exe"
)

if defined UV_EXE (
    if not exist ".venv\Scripts\python.exe" (
        echo [2/4] 正在自动配置独立 Python 3.12 环境...
        "%UV_EXE%" venv --python 3.12 .venv
    )
    if not exist ".venv\.deps_ok" (
        echo [3/4] 正在安装后端依赖（优先清华镜像源）...
        "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" -r server\requirements.txt --index-url https://pypi.tuna.tsinghua.edu.cn/simple
        if errorlevel 1 "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" -r server\requirements.txt
        if not errorlevel 1 echo ok > ".venv\.deps_ok"
    )
    where mineru >nul 2>&1
    if errorlevel 1 (
        if not exist ".venv\Scripts\mineru.exe" (
            echo [4/4] 未检测到 MinerU，正在自动安装 MinerU（首次耗时略长请稍候）...
            "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" "mineru[core]" --index-url https://pypi.tuna.tsinghua.edu.cn/simple
            if errorlevel 1 "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" mineru --index-url https://pypi.tuna.tsinghua.edu.cn/simple
            if errorlevel 1 "%UV_EXE%" pip install --python ".venv\Scripts\python.exe" mineru
        )
    )
) else (
    echo [提示] 未能下载 uv，回退使用系统 Python...
    where python >nul 2>&1
    if errorlevel 1 (
        echo [错误] 未找到 uv 或 Python，请先检查网络或安装 Python 3.10+。
        pause
        exit /b 1
    )
    if not exist ".venv\Scripts\python.exe" python -m venv .venv
    if not exist ".venv\.deps_ok" (
        ".venv\Scripts\pip.exe" install -r server\requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
        if errorlevel 1 ".venv\Scripts\pip.exe" install -r server\requirements.txt
        if not errorlevel 1 echo ok > ".venv\.deps_ok"
    )
    where mineru >nul 2>&1
    if errorlevel 1 (
        if not exist ".venv\Scripts\mineru.exe" (
            echo [4/4] 正在自动安装 MinerU...
            ".venv\Scripts\pip.exe" install mineru -i https://pypi.tuna.tsinghua.edu.cn/simple
        )
    )
)

if not exist "server\config.json" copy "server\config.example.json" "server\config.json" >nul

echo.
echo 本地后端已启动，翻译期间请保持此窗口打开：
".venv\Scripts\python.exe" server\server.py
pause
