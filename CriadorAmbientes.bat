@echo off
REM Criador de Ambientes Protheus - abre o app no navegador
REM   CriadorAmbientes.bat            abre o app (se ja estiver sempre ligado, so abre o navegador)
REM   CriadorAmbientes.bat instalar   deixa sempre ligado em http://localhost:18150 (inicia no logon)
REM   CriadorAmbientes.bat remover    desfaz o "sempre ligado"
REM   (ou de dois cliques em "Instalar - sempre ligado.bat")
REM caminho e argumento vao por variavel de ambiente: assim aspas/apostrofos no caminho nao quebram o PowerShell
set "CA_BAT=%~f0"
set "CA_ARG=%~1"

if "%~1"=="" (
  powershell -NoProfile -Command "$c = New-Object Net.Sockets.TcpClient; try { $c.Connect('127.0.0.1', 18150); exit 0 } catch { exit 1 } finally { $c.Close() }"
  if not errorlevel 1 (
    start "" "http://localhost:18150/"
    exit /b
  )
)

net session >nul 2>&1
if not errorlevel 1 goto admin
echo Pedindo permissao de administrador...
if "%~1"=="" (
  powershell -NoProfile -Command "Start-Process -FilePath $env:CA_BAT -Verb RunAs"
) else (
  powershell -NoProfile -Command "Start-Process -FilePath $env:CA_BAT -ArgumentList $env:CA_ARG -Verb RunAs"
)
if errorlevel 1 (
  echo.
  echo Nao foi possivel abrir como administrador [UAC cancelado ou sem permissao].
  pause
)
exit /b

:admin
if /i "%~1"=="instalar" (
  call :confere_node
  if errorlevel 1 exit /b 1
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\inicializacao.ps1" -Instalar
  pause
  exit /b
)
if /i "%~1"=="remover" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\inicializacao.ps1" -Desinstalar
  pause
  exit /b
)
call :confere_node
if errorlevel 1 exit /b 1
node --disable-warning=ExperimentalWarning "%~dp0app\servidor\principal.ts"
if errorlevel 1 pause
exit /b

:confere_node
node -e "process.exit(process.features.typescript && require('module').stripTypeScriptTypes ? 0 : 1)" >nul 2>&1
if not errorlevel 1 exit /b 0
echo.
echo O app precisa do Node.js 22.18 ou mais novo. Para instalar, rode:
echo   winget install OpenJS.NodeJS.LTS
echo Depois feche esta janela e abra o CriadorAmbientes.bat de novo.
echo.
pause
exit /b 1
