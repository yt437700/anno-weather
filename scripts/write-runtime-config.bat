@echo off
rem ---------------------------------------------------------------------------
rem 写出运行程序的 DevKit 目录配置（任务 031，Windows）
rem
rem 写两处（内容相同）：
rem   1. <kit>\runtime\anno\resources\devkit-config.json   运行程序优先读取
rem   2. <kit>\devkit-config.json                          位于"安装目录"之外
rem
rem 为什么要有第 2 处：
rem   Windows 自动更新会把整个安装目录（<kit>\runtime\anno）换掉，然后**直接拉起
rem   exe**（不经过启动脚本）。此时 resources\ 那份已被删除，只有安装目录之外的
rem   这一份还活着，保证更新后第一次启动仍认得出套件（数据目录/插件工作目录）。
rem
rem 目录写成相对路径（相对 process.execPath 所在目录 = runtime\anno\）：
rem   ..\..\data              = <kit>\data
rem   ..\..\workspace\plugins = <kit>\workspace\plugins
rem
rem 本脚本只写配置，不改动程序、不授予任何能力。
rem 用法： scripts\write-runtime-config.bat [<kit 根目录>]
rem
rem 实现注意： Windows 批处理会把整段 ( ) 块一次性解析，%CD% 会在 pushd 之前
rem 就被展开，因此这里用 goto 标签分支，避免"拿到错误的当前目录"。
rem ---------------------------------------------------------------------------
setlocal

set "HERE=%~dp0.."
if "%~1"=="" goto :use_here
pushd "%~1" >nul 2>&1
if errorlevel 1 goto :bad_dir
goto :have_dir

:use_here
pushd "%HERE%" >nul 2>&1
if errorlevel 1 goto :bad_dir

:have_dir
set "KIT_DIR=%CD%"
popd

set "CONFIG_RESOURCES=%KIT_DIR%\runtime\anno\resources\devkit-config.json"
set "CONFIG_KIT_ROOT=%KIT_DIR%\devkit-config.json"
set "DATA_DIR=%KIT_DIR%\data"
set "PLUGIN_DIR=%KIT_DIR%\workspace\plugins"

if not exist "%DATA_DIR%" mkdir "%DATA_DIR%" >nul 2>&1
if not exist "%PLUGIN_DIR%" mkdir "%PLUGIN_DIR%" >nul 2>&1

set "RC=0"

call :write_one "%CONFIG_RESOURCES%"
if errorlevel 1 set "RC=1"
call :write_one "%CONFIG_KIT_ROOT%"
if errorlevel 1 set "RC=1"

if "%RC%"=="1" (
  echo [devkit] 警告：目录配置写入失败 1>&2
  echo [devkit] 原因通常是套件目录只读或权限不足；程序仍会启动，但会退回默认数据目录， 1>&2
  echo [devkit] 且不会扫描 workspace\plugins。请把套件解压到可写目录后重试。 1>&2
  endlocal
  exit /b 1
)

echo [devkit] 目录配置已写出：%CONFIG_RESOURCES%（+ %CONFIG_KIT_ROOT%）
endlocal
exit /b 0

:write_one
set "TARGET=%~1"
for %%D in ("%TARGET%") do if not exist "%%~dpD" mkdir "%%~dpD" >nul 2>&1
> "%TARGET%" echo {
>>"%TARGET%" echo   "enabled": true,
>>"%TARGET%" echo   "channel": "dev",
>>"%TARGET%" echo   "dataDir": "../../data",
>>"%TARGET%" echo   "externalPluginsDir": "../../workspace/plugins",
>>"%TARGET%" echo   "generator": "anno-plugin-devkit/scripts/write-runtime-config.bat"
>>"%TARGET%" echo }
if not exist "%TARGET%" exit /b 1
exit /b 0

:bad_dir
echo [devkit] 无法进入套件目录：%~1 1>&2
endlocal
exit /b 2
