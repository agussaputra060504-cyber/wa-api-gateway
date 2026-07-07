@echo off
title WA API Gateway - Setup Pertama Kali
color 0A
echo.
echo ================================================
echo   WA API Gateway - Setup Pertama Kali
echo ================================================
echo.

:: Cek Node.js
node --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js tidak ditemukan!
    echo Unduh dan install dari: https://nodejs.org ^(pilih LTS^)
    echo Setelah install Node.js, jalankan setup.bat ini lagi.
    pause
    exit /b 1
)
echo [OK] Node.js ditemukan: 
node --version

:: Install pnpm
echo.
echo [1/4] Install pnpm...
call npm install -g pnpm >nul 2>&1
pnpm --version >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Gagal install pnpm. Pastikan Node.js sudah terinstall.
    pause
    exit /b 1
)
echo [OK] pnpm siap:
pnpm --version

:: Install dependencies
echo.
echo [2/4] Install dependencies ^(mungkin butuh beberapa menit^)...
call pnpm install --no-frozen-lockfile
if errorlevel 1 (
    echo [ERROR] Gagal install dependencies.
    pause
    exit /b 1
)
echo [OK] Dependencies terinstall.

:: Build project
echo.
echo [3/4] Build project...
call pnpm --filter @workspace/api-server run build
if errorlevel 1 (
    echo [ERROR] Build gagal.
    pause
    exit /b 1
)
echo [OK] Build selesai.

:: Download cloudflared
echo.
echo [4/4] Download Cloudflare Tunnel ^(cloudflared^)...
if exist "windows\cloudflared.exe" (
    echo [OK] cloudflared.exe sudah ada, skip download.
) else (
    powershell -Command "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'windows\cloudflared.exe'"
    if errorlevel 1 (
        echo [ERROR] Gagal download cloudflared.
        echo Download manual dari: https://github.com/cloudflare/cloudflared/releases/latest
        echo Simpan sebagai: windows\cloudflared.exe
        pause
        exit /b 1
    )
    echo [OK] cloudflared.exe berhasil didownload.
)

echo.
echo ================================================
echo   Setup SELESAI!
echo   Sekarang jalankan: start-gateway.bat
echo ================================================
echo.
pause
