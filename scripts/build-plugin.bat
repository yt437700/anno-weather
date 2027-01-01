@echo off
rem Anno Plugin DevKit 插件编译脚本（Windows）
rem ----------------------------------------------------------------------------
rem 优先执行项目 package.json 的 build 脚本；没有时回退到套件或本地 TypeScript。
rem   scripts\build-plugin.bat <插件工程目录>
rem ----------------------------------------------------------------------------
setlocal

set "HERE=%~dp0.."
pushd "%HERE%" >nul
set "HERE=%CD%"
popd >nul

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
  echo [devkit] %PROJECT% 缺少 tsconfig.json
  exit /b 2
)

pushd "%PROJECT%" || exit /b 2
set "PROJECT=%CD%"
echo [devkit] 编译插件工程: %PROJECT%

set "HAS_BUILD="
if exist package.json (
  node -e "const p=require('./package.json');process.exit(p.scripts&&p.scripts.build?0:1)" >nul 2>&1
  if not errorlevel 1 set "HAS_BUILD=1"
)

if defined HAS_BUILD (
  echo [devkit] 检测到 package.json build，执行项目构建
  call npm run build
  if errorlevel 1 (
    popd
    exit /b %ERRORLEVEL%
  )
) else (
  set "TSC=%HERE%\tools\typescript\bin\tsc"
  if not exist "%TSC%" set "TSC=%PROJECT%\node_modules\typescript\bin\tsc"
  if not exist "%TSC%" (
    echo [devkit] 找不到 TypeScript 编译器：请运行 npm install 或补齐 %HERE%\tools\typescript\bin\tsc
    popd
    exit /b 2
  )
  echo [devkit] 使用 TypeScript 编译器: %TSC%
  node "%TSC%" -p tsconfig.json
  if errorlevel 1 (
    popd
    exit /b %ERRORLEVEL%
  )
)

set "OUT_DIR=dist"
for /f "usebackq delims=" %%A in (`node -e "const fs=require('fs');const s=fs.readFileSync('tsconfig.json','utf8').replace(/\/\/.*$/gm,'').replace(/\/\\*[\\s\\S]*?\\*\//g,'');const m=s.match(/\"outDir\"\\s*:\\s*\"([^\"]+)\"/);process.stdout.write(m?m[1]:'' )"`) do set "OUT_DIR=%%A"

if exist "%OUT_DIR%\main.js" (
  echo [devkit] 产物: %CD%\%OUT_DIR%\main.js
) else (
  echo [devkit] 编译完成，但未找到入口产物 main.js；请检查 tsconfig.json 的 outDir
  popd
  exit /b 1
)

popd
endlocal
