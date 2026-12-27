@echo off
rem Anno Plugin DevKit 启动脚本（Windows）
rem ---------------------------------------------------------------------------
rem 自动使用套件自己的数据目录与插件工作目录：
rem   <kit>\data               程序数据（配置 / 日志 / 插件存储 / 缓存）
rem   <kit>\workspace\plugins  你的插件（<插件ID>\main.js）
rem 这两条路径由本脚本在每次启动前写入
rem   <kit>\runtime\anno\resources\devkit-config.json   （每次启动重写）
rem   <kit>\devkit-config.json                          （安装目录之外，更新后仍存活）
rem 任务 031：不再打进程序载荷，程序自动更新后这里会重新写好。
rem
rem 可选环境变量：
rem   ANNO_DEVKIT_NO_SANDBOX=1   以 --no-sandbox 启动
rem 其余参数原样透传给主程序。
rem ---------------------------------------------------------------------------
setlocal

set "HERE=%~dp0.."
pushd "%HERE%" >nul
set "HERE=%CD%"
popd >nul

set "RUNTIME=%HERE%\runtime\anno\anno-elec.exe"
set "DATA_DIR=%HERE%\data"
set "PLUGIN_DIR=%HERE%\workspace\plugins"

if not exist "%RUNTIME%" (
  echo [devkit] 找不到可执行的主程序运行时: "%RUNTIME%"
  echo [devkit] 套件可能解压不完整，或当前平台/架构不匹配。
  exit /b 2
)

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%"
if not exist "%PLUGIN_DIR%" mkdir "%PLUGIN_DIR%"

rem 每次启动重写目录配置（幂等；自动更新替换程序载荷后自动恢复）。
rem 写失败不阻止启动：明确告警，避免"静默变成默认数据目录"。
call "%~dp0write-runtime-config.bat" "%HERE%" >nul
if errorlevel 1 echo [devkit] 警告：目录配置重写失败，本次可能使用默认数据目录且不扫描 workspace\plugins。1>&2

echo [devkit] runtime : %RUNTIME%
echo [devkit] data    : %DATA_DIR%
echo [devkit] plugins : %PLUGIN_DIR%
echo [devkit] 日志    : %DATA_DIR%\logs\app.log

set "EXTRA="
if "%ANNO_DEVKIT_NO_SANDBOX%"=="1" set "EXTRA=--no-sandbox"

"%RUNTIME%" %EXTRA% %*
endlocal
