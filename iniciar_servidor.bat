@echo off
title Servidor Local - Dashboard Evergreen
chcp 65001 > nul
cd /d "%~dp0"

echo ========================================================
echo   Iniciando Servidor Local para Dashboard Evergreen...
echo ========================================================

rem Usa el Python portable de la carpeta "python_portable" (no hace falta instalar nada); si no esta, el Python instalado en el equipo.
set "PY=%~dp0python_portable\python.exe"
if not exist "%PY%" set "PY=python"

"%PY%" --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] No se encontro Python.
    echo Copia la carpeta "python_portable" junto a este archivo, o instala Python y anadelo al PATH.
    echo.
    pause
    exit /b 1
)

"%PY%" servidor.py %*
if %errorlevel% neq 0 (
    echo.
    echo El servidor finalizo o se cerro con error.
    pause
)
