@echo off
title WA API Gateway
color 0A
setlocal enabledelayedexpansion

set "WORKDIR=%USERPROFILE%\wa-gateway"
set "NODE_DIR=%WORKDIR%\node"
set "NODE_EXE=%NODE_DIR%\node.exe"
set "CF_EXE=%WORKDIR%\cloudflared.exe"
set "REPO_DIR=%WORKDIR%\repo"
set "PORT=3000"

echo.
echo ================================================
echo   WA API Gateway - Setup Otomatis (Tanpa Admin)
echo ================================================
echo   Folder kerja: %WORKDIR%
echo ================================================
echo.

:: Buat folder kerja
if not exist "%WORKDIR%" mkdir "%WORKDIR%"

:: ── 1. NODE.JS PORTABLE ──────────────────────────────────────────────────────
if exist "%NODE_EXE%" (
    echo [OK] Node.js portable sudah ada.
) else (
    echo [1/3] Download Node.js portable ^(~30 MB^)...
    set "NODE_ZIP=%WORKDIR%\node.zip"
    powershell -NoProfile -Command ^
        "Invoke-WebRequest -Uri 'https://nodejs.org/dist/v20.19.3/node-v20.19.3-win-x64.zip' -OutFile '%WORKDIR%\node.zip' -UseBasicParsing"
    if not exist "%WORKDIR%\node.zip" (
        echo [ERROR] Gagal download Node.js. Cek koneksi internet.
        pause & exit /b 1
    )
    echo [1/3] Ekstrak Node.js...
    powershell -NoProfile -Command ^
        "Expand-Archive -Path '%WORKDIR%\node.zip' -DestinationPath '%WORKDIR%\node_tmp' -Force"
    :: Pindahkan isi folder ke NODE_DIR
    for /d %%D in ("%WORKDIR%\node_tmp\node-*") do (
        move "%%D" "%NODE_DIR%" >nul
    )
    rmdir /s /q "%WORKDIR%\node_tmp" 2>nul
    del "%WORKDIR%\node.zip" 2>nul
    if not exist "%NODE_EXE%" (
        echo [ERROR] Ekstrak Node.js gagal.
        pause & exit /b 1
    )
    echo [OK] Node.js siap.
)

:: Tambah node ke PATH sesi ini
set "PATH=%NODE_DIR%;%NODE_DIR%\node_modules\.bin;%PATH%"

:: ── 2. CLOUDFLARED ────────────────────────────────────────────────────────────
if exist "%CF_EXE%" (
    echo [OK] cloudflared sudah ada.
) else (
    echo [2/3] Download cloudflared...
    powershell -NoProfile -Command ^
        "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '%CF_EXE%' -UseBasicParsing"
    if not exist "%CF_EXE%" (
        echo [ERROR] Gagal download cloudflared.
        pause & exit /b 1
    )
    echo [OK] cloudflared siap.
)

:: ── 3. REPO (download ZIP dari GitHub) ───────────────────────────────────────
if exist "%REPO_DIR%\artifacts\api-server\dist\index.mjs" (
    echo [OK] Repo sudah ada.
    echo      Mau update ke versi terbaru? ^(Y/N^)
    choice /c YN /n /t 5 /d N
    if errorlevel 2 goto :run
    echo [3/3] Update repo...
    rmdir /s /q "%REPO_DIR%" 2>nul
)

if not exist "%REPO_DIR%\artifacts\api-server\dist\index.mjs" (
    echo [3/3] Download repo dari GitHub...
    powershell -NoProfile -Command ^
        "Invoke-WebRequest -Uri 'https://github.com/agussaputra060504-cyber/wa-api-gateway/archive/refs/heads/main.zip' -OutFile '%WORKDIR%\repo.zip' -UseBasicParsing"
    if not exist "%WORKDIR%\repo.zip" (
        echo [ERROR] Gagal download repo.
        pause & exit /b 1
    )
    echo [3/3] Ekstrak repo...
    powershell -NoProfile -Command ^
        "Expand-Archive -Path '%WORKDIR%\repo.zip' -DestinationPath '%WORKDIR%\repo_tmp' -Force"
    for /d %%D in ("%WORKDIR%\repo_tmp\wa-api-gateway-*") do (
        move "%%D" "%REPO_DIR%" >nul
    )
    rmdir /s /q "%WORKDIR%\repo_tmp" 2>nul
    del "%WORKDIR%\repo.zip" 2>nul
)

if not exist "%REPO_DIR%\artifacts\api-server\dist\index.mjs" (
    echo [ERROR] File dist tidak ditemukan setelah ekstrak.
    pause & exit /b 1
)
echo [OK] Repo siap.

:run
:: ── 4. JALANKAN SERVER ────────────────────────────────────────────────────────
echo.
echo ================================================
echo   Menjalankan server...
echo ================================================
echo.

:: Buat folder sessions
if not exist "%REPO_DIR%\data\sessions" mkdir "%REPO_DIR%\data\sessions"

:: Fix path di dist (ganti path Replit ke path lokal)
set "DIST_INDEX=%REPO_DIR%\artifacts\api-server\dist\index.mjs"
powershell -NoProfile -Command ^
    "$f='%DIST_INDEX%'; $old='/home/runner/workspace/artifacts/api-server/dist'; $new='%REPO_DIR:\=/%/artifacts/api-server/dist'; (Get-Content $f -Raw) -replace [regex]::Escape($old), $new | Set-Content $f -NoNewline"

:: Jalankan server di window baru
start "WA Gateway - Server" cmd /k "set PORT=%PORT% && \"%NODE_EXE%\" \"%REPO_DIR%\artifacts\api-server\dist\index.mjs\""

echo Menunggu server siap (5 detik)...
timeout /t 5 /nobreak >nul

:: ── 5. CLOUDFLARE TUNNEL ─────────────────────────────────────────────────────
echo.
echo ================================================
echo   URL PUBLIK AKAN MUNCUL DI BAWAH INI
echo   Tunggu 5-10 detik...
echo   Salin URL "trycloudflare.com" ke Google Apps Script
echo ================================================
echo.
"%CF_EXE%" tunnel --url http://localhost:%PORT%

echo.
pause
