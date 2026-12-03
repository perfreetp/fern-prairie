@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 星穹公会团本排期台

if not exist node_modules (
  echo [setup] 首次运行，安装前端依赖...
  call npm install --no-audit --no-fund
  if errorlevel 1 ( echo 依赖安装失败 & pause & exit /b 1 )
)

if not exist dist (
  echo [build] 构建前端产物...
  call npm run build
  if errorlevel 1 ( echo 构建失败 & pause & exit /b 1 )
)

echo.
echo [start] 排期台服务启动中...
echo [start] 浏览器打开: http://127.0.0.1:8791
echo [start] 按 Ctrl+C 停止
echo.
node server\server.js
pause
