@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title seentao 素材生成

echo ============================================================
echo   seentao_course_task 素材生成
echo   工作目录: %CD%
echo ============================================================
echo.

rem ---------- 1/4 检查 Node ----------
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] 没有找到 node。请先安装 Node.js 22.18 或更高版本: https://nodejs.org/
    echo.
    echo 按任意键关闭窗口...
    pause >nul
    exit /b 1
)

set NODE_MAJOR=0
for /f "tokens=1 delims=." %%a in ('node -v') do set NODE_MAJOR=%%a
set NODE_MAJOR=%NODE_MAJOR:v=%
echo [INFO] Node 版本: %NODE_MAJOR%
if %NODE_MAJOR% LSS 22 (
    echo [WARN] Node 版本低于 22，可能无法直接执行 .ts 脚本，建议升级到 22.18 以上。
)

rem ---------- 2/4 检查脚本 ----------
if not exist "seentao-materials.ts" (
    echo.
    echo [ERROR] 找不到 seentao-materials.ts，请把它和本文件放在同一个目录里。
    echo.
    echo 按任意键关闭窗口...
    pause >nul
    exit /b 1
)

rem ---------- 3/4 探测依赖 ----------
rem 只探测、不安装、不生成任何文件。
rem 交给脚本自己的 --check-deps 判断：本地 node_modules 与全局安装都算可用，
rem 所以不要在这里用 if exist 或只查本地（pnpm 的软链结构会误判，全局安装也会被漏掉）。
node "seentao-materials.ts" --check-deps
if errorlevel 1 (
    echo [WARN] mysql2 不可用。本文件不会自动安装依赖，也不会生成 node_modules。
    echo [WARN] 任选其一: pnpm add mysql2 （装到脚本目录） 或 pnpm add -g mysql2 （装到全局）
    echo.
)

rem ---------- 4/4 执行 ----------
echo [INFO] 开始执行。命中多条时会列出候选行，按提示输入序号选择即可。
echo.
node "seentao-materials.ts"
set "EXITCODE=%ERRORLEVEL%"
echo.
if "%EXITCODE%"=="0" (
    echo [ OK ] 执行完成，产物在 result 目录里。
) else (
    echo [ERROR] 执行结束，退出码 %EXITCODE%
    echo [HINT ] 若上面报 import.meta 或模块相关错误，请在脚本目录的 package.json 里补一行 "type": "module"
)
echo.
echo 按任意键关闭窗口...
pause >nul
endlocal
