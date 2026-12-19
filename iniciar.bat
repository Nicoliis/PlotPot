@echo off
rem Nuevo (rama folio-ideas): entorno local de pruebas.
rem 1) Levanta Supabase local en Docker (Docker Desktop tiene que estar abierto).
rem 2) Sirve PlotPot en http://localhost:8000 y abre el navegador.
cd /d "%~dp0"
echo Levantando Supabase local (Docker)...
call npx --yes supabase@latest start
if errorlevel 1 (
  echo.
  echo No pude levantar Supabase. Fijate que Docker Desktop este abierto.
  pause
  exit /b 1
)
echo.
echo Panel de la base (Supabase Studio): http://localhost:54323
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0dev\servidor.ps1"
