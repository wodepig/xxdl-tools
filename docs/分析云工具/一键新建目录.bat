@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title create material dirs

echo ============================================================
echo   Create material dirs (read list -^> mkdir -^> req.json)
echo   WorkDir: %CD%
echo ============================================================
echo.

rem ---------- 1/3 check node ----------
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] node not found. Install Node.js 22.18+ first: https://nodejs.org/
    echo.
    echo Press any key to close...
    pause >nul
    exit /b 1
)
echo [INFO] Node version:
node -v
echo.

rem ---------- 2/3 check script ----------
if not exist "新建素材目录.ts" (
    echo [ERROR] file not found: 新建素材目录.ts
    echo         put it in the same folder as this .bat
    echo.
    echo Press any key to close...
    pause >nul
    exit /b 1
)

rem ---------- 3/3 run ----------
rem default list file: 清单.json (same folder)
rem you may also drag any other list file into this window and press Enter
set "LIST=%~1"
if "%LIST%"=="" (
    set /p "LIST=List file [Enter = 清单.json]: "
)
echo.
echo [INFO] list file: %LIST%
echo.
node "新建素材目录.ts" "%LIST%"
set "EXITCODE=%ERRORLEVEL%"
echo.
if "%EXITCODE%"=="0" (
    echo [ OK ] done. material dirs created.
) else (
    echo [ERROR] exit code %EXITCODE%
    echo [HINT ] code 2 = some entries in the list file are invalid (see [ERROR] lines above)
)
echo.
echo Press any key to close...
pause >nul
endlocal
