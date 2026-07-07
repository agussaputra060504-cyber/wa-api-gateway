@echo off
title WA API Gateway
color 0A

:: Pastikan dijalankan dari root folder project
cd /d "%~dp0\.."

echo.
echo ================================================
echo   WA API Gateway - Starting...
echo ================================================
echo.

:: Cek build sudah ada
if not exist "artifacts\api-server\dist\index.mjs" (
    echo [ERROR] Build belum ada. Jalankan setup.bat dulu!
    pause
    exit /b 1
)

:: Cek cloudflared
if not exist "windows\cloudflared.exe" (
    echo [ERROR] cloudflared.exe tidak ditemukan. Jalankan setup.bat dulu!
    pause
    exit /b 1
)

:: Set PORT
set PORT=3000

:: Buat folder data jika belum ada
if not exist "data\sessions" mkdir data\sessions

:: Jalankan server di window terpisah
echo [1/2] Menjalankan API Server di port %PORT%...
start "WA API Gateway - Server" cmd /k "set PORT=3000 && node --enable-source-maps artifacts/api-server/dist/index.mjs"

:: Tunggu server siap
echo Menunggu server siap...
timeout /t 4 /nobreak > nul

:: Jalankan cloudflare tunnel
echo.
echo [2/2] Membuka Cloudflare Tunnel...
echo.
echo ================================================
echo   URL PUBLIK ANDA AKAN MUNCUL DI BAWAH INI
echo   ^(tunggu 5-10 detik^)
echo.
echo   Salin URL yang ada tulisan "trycloudflare.com"
echo   dan paste ke Google Apps Script Anda
echo ================================================
echo.
windows\cloudflared.exe tunnel --url http://localhost:%PORT%

echo.
echo Server dimatikan.
pause
