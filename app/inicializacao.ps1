# =====================================================================
#  Criador de Ambientes - deixa o app sempre ligado em http://localhost:18150
#  Cria a tarefa agendada "CriadorAmbientes": inicia no logon do usuario atual,
#  oculta, com privilegio de administrador (sem UAC a cada uso).
#    inicializacao.ps1 -Instalar      (precisa rodar como administrador)
#    inicializacao.ps1 -Desinstalar
# =====================================================================
param([switch]$Instalar, [switch]$Desinstalar)
$ErrorActionPreference = 'Stop'
$TAREFA = 'CriadorAmbientes'
$URL = 'http://localhost:18150/'
$app = $PSScriptRoot
$atalho = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Criador de Ambientes.url'

# encerra o app em modo fixo: o atual (node) e o das versoes antigas (servidor.ps1)
function Parar-Fixo {
  Stop-ScheduledTask -TaskName $TAREFA -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -Filter "Name='node.exe' or Name='powershell.exe'" |
    Where-Object { $_.CommandLine -match 'servidor\.ps1.*-Fixo|servidor[\\/]principal\.ts.*--fixo' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

if ($Desinstalar) {
  Parar-Fixo
  Unregister-ScheduledTask -TaskName $TAREFA -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item $atalho -Force -ErrorAction SilentlyContinue
  Write-Host 'Tarefa removida. O app volta a ser aberto pelo CriadorAmbientes.bat.'
  exit 0
}

if ($Instalar) {
  $usuario = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $node) { throw 'Node.js nao encontrado. Instale com: winget install OpenJS.NodeJS.LTS' }
  # o powershell so existe para esconder a janela; quem serve o app e o node
  $cmd = "& '$($node -replace "'", "''")' --disable-warning=ExperimentalWarning '$((Join-Path $app 'servidor\principal.ts') -replace "'", "''")' --fixo --sem-navegador; exit `$LASTEXITCODE"
  $args1 = '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -EncodedCommand ' + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
  Parar-Fixo
  $acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $args1 -WorkingDirectory $app
  $gatilho = New-ScheduledTaskTrigger -AtLogOn -User $usuario
  $principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Highest
  $cfg = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -StartWhenAvailable
  Register-ScheduledTask -TaskName $TAREFA -Action $acao -Trigger $gatilho -Principal $principal -Settings $cfg `
    -Description "Criador de Ambientes Protheus em $URL" -Force | Out-Null
  Start-ScheduledTask -TaskName $TAREFA
  [IO.File]::WriteAllText($atalho, "[InternetShortcut]`r`nURL=$URL`r`n")
  Write-Host "Tarefa '$TAREFA' criada para $usuario e iniciada."
  Write-Host "Acesse: $URL  (atalho 'Criador de Ambientes' na Area de Trabalho)"
  exit 0
}
Write-Host 'Use -Instalar ou -Desinstalar.'
