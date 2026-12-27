@echo off
rem Anno Plugin DevKit 插件编译脚本（Windows）
rem ---------------------------------------------------------------------------
rem 用套件自带的 TypeScript 编译器编译一个插件工程（无需 npm install）：
rem   scripts\build-plugin.bat <插件工程目录>
rem
rem 约定：<插件工程目录> 里有 tsconfig.json（module: commonjs）与 sdk\index.d.ts，
rem 产物默认在 <插件工程目录>\dist\main.js。
rem ---------------------------------------------------------------------------
setlocal

set "HERE=%~dp0.."
pushd "%HERE%" >nul
set "HERE=%CD%"
popd >nul

set "TSC=%HERE%\tools\typescript\bin\tsc"
set "PROJECT=%~1"

if "%PROJECT%"=="" (
  echo 用法: scripts\build-plugin.bat ^<插件工程目录^>
  exit /b 2
)
if not exist "%PROJECT%" (
  echo [devkit] 插件工程目录不存在: %PROJECT%
  exit /b 2
)
if not exist "%PROJECT%\tsconfig.json" (
  echo [devkit] %PROJECT% 缺少 tsconfig.json（可参考 sdk\templates\basic\tsconfig.json）
  exit /b 2
)
if not exist "%TSC%" (
  echo [devkit] 套件缺少自带 TypeScript: %TSC%
  exit /b 2
)

pushd "%PROJECT%"
echo [devkit] 编译插件工程: %PROJECT%
node "%TSC%" -p tsconfig.json
set "BUILD_EXIT=%ERRORLEVEL%"
popd

if not "%BUILD_EXIT%"=="0" exit /b %BUILD_EXIT%

if exist "%PROJECT%\dist\main.js" (
  echo [devkit] 产物: %PROJECT%\dist\main.js
  echo [devkit] 下一步: 复制到 ^<kit^>\workspace\plugins\^<插件ID^>\main.js
) else (
  echo [devkit] 编译完成，但未找到 dist\main.js；请检查 tsconfig.json 的 outDir
  exit /b 1
)
endlocal
