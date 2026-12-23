# =====================================================================
#  Ponte entre o servidor Node (app\servidor\ponte.ts) e o motor em PowerShell.
#  Um pedido por linha na entrada: base64 de {"id":1,"op":"bases/estado","b":{...}}
#  Uma resposta por linha na saida: "@@CA " + base64 de JSON. O que nao comeca com @@CA e ignorado,
#  entao Write-Host no motor nao atrapalha. Base64 evita problema de acento e codificacao do console.
#    -Papel atender   fica no ar respondendo pedidos, um por vez
#    -Papel tarefa    espera um unico pedido, com tipo 'job' (acao numa base) ou 'criar' (ambiente), executa e termina
# =====================================================================
param([string]$Papel = 'atender')
$ErrorActionPreference = 'Stop'
$AppDir = $PSScriptRoot
. (Join-Path $AppDir 'motor.ps1')
. (Join-Path $AppDir 'bases.ps1')
Add-Type -AssemblyName System.Windows.Forms

$entrada = New-Object IO.StreamReader ([Console]::OpenStandardInput(), [Text.Encoding]::ASCII)
$saida = [Console]::OpenStandardOutput()
function Ponte-Ler {
  $l = $entrada.ReadLine()
  if ($null -eq $l) { return $null }
  return ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($l)) | ConvertFrom-Json)
}
function Ponte-Enviar($obj) {
  $json = $obj | ConvertTo-Json -Depth 20 -Compress
  $by = [Text.Encoding]::ASCII.GetBytes('@@CA ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)) + "`n")
  $saida.Write($by, 0, $by.Length); $saida.Flush()
}

function Escolher($tipo, $titulo, $filtro, $inicial) {
  $dono = New-Object Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen'; Size = (New-Object Drawing.Size 1, 1) }
  $dono.Show(); $dono.Activate()
  try {
    if ($tipo -eq 'pasta') {
      $d = New-Object Windows.Forms.FolderBrowserDialog
      $d.Description = $titulo; $d.ShowNewFolderButton = $false
      if ($inicial -and (Test-Path $inicial)) { $d.SelectedPath = $inicial }
      if ($d.ShowDialog($dono) -eq 'OK') { return $d.SelectedPath }
    } else {
      $d = New-Object Windows.Forms.OpenFileDialog
      $d.Title = $titulo; $d.Filter = $(if ($filtro) { $filtro } else { 'Todos (*.*)|*.*' })
      if ($inicial -and (Test-Path $inicial)) { $d.InitialDirectory = $(if ((Get-Item $inicial).PSIsContainer) { $inicial } else { Split-Path $inicial }) }
      if ($d.ShowDialog($dono) -eq 'OK') { return $d.FileName }
    }
  } finally { $dono.Close(); $dono.Dispose() }
  return $null
}

# cada operacao devolve o objeto que vira a resposta da rota
function Ponte-Executar([string]$op, $b) {
  switch ($op) {
    'eco' { return @{ texto = "$($b.texto)" } }
    'detectar' { return (Detectar "$($b.raiz)") }
    'escolher' { return @{ caminho = (Escolher $b.tipo $b.titulo $b.filtro $b.inicial) } }
    'binarios' { return (Inspecionar-Binarios $b) }
    'testar-banco' { return (Testar-Banco $b) }
    'validar' { return (Validar $b) }
    'abrir' {
      if ($b.alvo -match '^https?://localhost:\d+') { Start-Process $b.alvo }
      elseif (Test-Path $b.alvo) { Start-Process explorer.exe -ArgumentList (Q $b.alvo) }
      return @{ ok = $true }
    }
    'arte/estado' { return @{ login = (Arte-TemLogin); releases = @(Arte-Releases); cache = $script:ARTE_CACHE } }
    'arte/info' {
      $trocas = @{}; if ($b.appVersao) { $trocas.appserver = Arte-CaminhoVersao "$($b.release)" "$($b.appVersao)" }
      if ("$($b.rpoOrigem)") { $trocas.rpo = Arte-CaminhoRpo "$($b.release)" "$($b.rpoOrigem)" }
      return (Arte-Info "$($b.release)" -trocas $trocas)
    }
    'arte/next' { return @{ versoes = @(Arte-VersoesNext "$($b.release)") } }
    'arte/rpos' {
      $rel = "$($b.release)"
      if (-not $rel -and $b.id) { $x = Descobrir-Bases (Bases-Config).pasta | Where-Object { $_.id -eq "$($b.id)" } | Select-Object -First 1; if ($x) { $rel = "$($x.release)" } }
      if (-not $rel) { throw 'Escolha a release da base no card antes.' }
      $pais = if ("$($b.pais)") { "$($b.pais)" } else { 'bra' }
      return @{ release = $rel; pais = $pais; paises = @(Arte-PaisesAutomacao); rpos = @(Arte-RposAutomacao $rel $pais) }
    }
    'arte/login' {
      Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ('-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File ' + (Q (Join-Path $AppDir 'arte-login.ps1')))
      return @{ ok = $true }
    }
    'bases/estado' {
      $c = Bases-Config
      return @{ pasta = $c.pasta; bases = @(Descobrir-Bases $c.pasta); releases = @(Arte-Releases); login = (Arte-TemLogin) }
    }
    'bases/lista' { return @{ bases = @(Descobrir-Bases (Bases-Config).pasta | ForEach-Object { @{ id = $_.id; dir = $_.dir; ini = $_.ini } }) } }
    'bases/versoes' {
      $x = Descobrir-Bases (Bases-Config).pasta | Where-Object { $_.id -eq "$($b.id)" } | Select-Object -First 1
      if (-not $x -or -not $x.release) { throw 'Escolha a release da base no card antes.' }
      return @{ atual = (Versao-AppServer (Join-Path $x.dir 'appserver.exe')); versoes = @(if ("$($b.pasta)" -eq 'next') { Arte-VersoesNext $x.release } else { Arte-VersoesAppServer $x.release }) }
    }
    'bases/pasta' {
      if (-not $b.pasta -or -not (Test-Path -LiteralPath $b.pasta -PathType Container)) { throw 'Pasta nao encontrada.' }
      $c = Bases-Config; $c.pasta = "$($b.pasta)".TrimEnd('\'); Bases-Salvar $c
      return @{ ok = $true }
    }
    'bases/release' {
      $c = Bases-Config
      if ($b.release) { $c.releases["$($b.id)"] = "$($b.release)" } else { $c.releases.Remove("$($b.id)") }
      Bases-Salvar $c
      return @{ ok = $true }
    }
    'bases/dbaccess' {
      $c = Bases-Config
      $d = "$($b.dir)".Trim().TrimEnd('\')
      if ($d) {
        if (-not (Test-Path -LiteralPath (Join-Path $d 'dbaccess64.exe'))) { throw "Nao achei o dbaccess64.exe em $d." }
        if (-not (Test-Path -LiteralPath (Join-Path $d 'dbaccess.ini'))) { throw "Nao achei o dbaccess.ini em $d." }
        $c.dbaccess["$($b.id)"] = $d
      } else { $c.dbaccess.Remove("$($b.id)") }
      Bases-Salvar $c
      return @{ ok = $true }
    }
    'bases/ini/ler' { return (Ini-Ler "$($b.id)" "$($b.qual)") }
    'bases/ini/backup' { return (Ini-LerBackup "$($b.id)" "$($b.qual)" "$($b.nome)") }
    'bases/ini/gravar' { return (Ini-Gravar "$($b.id)" "$($b.qual)" "$($b.texto)" "$($b.hash)") }
    'webagent/lista' { return @{ webagents = @(WebAgent-Lista); navegadores = @(Navegadores) } }
    'webagent/adicionar' { WebAgent-Adicionar "$($b.exe)"; return @{ ok = $true } }
    'webagent/remover' { WebAgent-Remover "$($b.exe)"; return @{ ok = $true } }
    'webagent/abrir' { return (WebAgent-Abrir "$($b.exe)" "$($b.url)" "$($b.browser)") }
    default { throw "Operacao invalida: $op" }
  }
}

function Linha-Log([string]$msg) { return @{ t = (Get-Date).ToString('HH:mm:ss'); l = $msg } }

if ($Papel -eq 'atender') {
  while ($null -ne ($ped = Ponte-Ler)) {
    try { $res = Ponte-Executar "$($ped.op)" $ped.b; Ponte-Enviar @{ id = $ped.id; r = $res } }
    catch { Ponte-Enviar @{ id = $ped.id; erro = $_.Exception.Message } }
  }
  exit 0
}

$ped = Ponte-Ler
if ($null -eq $ped) { exit 0 }   # reserva que nao chegou a ser usada

if ($ped.tipo -eq 'job') {
  $log = { param($m) Ponte-Enviar @{ linhas = @(Linha-Log "$m") } }
  $certo = $false
  try {
    & $log ">>> $($ped.titulo): $($ped.id)"
    Executar-Acao-Base "$($ped.id)" "$($ped.acao)" $log "$($ped.appLocal)" "$($ped.versao)" | Out-Null
    & $log '<<< Concluido.'; $certo = $true
  } catch { & $log ('ERRO: ' + $_.Exception.Message) }
  Ponte-Enviar @{ fim = $true; sucesso = $certo }
  exit 0
}

if ($ped.tipo -eq 'criar') {
  # Criar-Ambiente escreve em $sync; aqui so se le o que mudou e manda para o Node
  $sync = [hashtable]::Synchronized(@{ rodando = $true; fim = $false; sucesso = $false; continuar = $true; cfg = $ped.cfg
      linhas = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList))
      etapas = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList)) })
  foreach ($e in $ped.etapas) { [void]$sync.etapas.Add([hashtable]::Synchronized(@{ id = $e.id; nome = $e.nome; estado = 'pendente' })) }
  $ps = [PowerShell]::Create()
  [void]$ps.AddScript({
      param($motor, $cfg, $sync)
      $ErrorActionPreference = 'Stop'
      try { . $motor; Criar-Ambiente $cfg $sync }
      catch { [void]$sync.linhas.Add(@{ t = (Get-Date).ToString('HH:mm:ss'); l = 'ERRO inesperado: ' + $_.Exception.Message; k = 'e' }); $sync.fim = $true }
      finally { $sync.rodando = $false }
    }).AddArgument((Join-Path $AppDir 'motor.ps1')).AddArgument($ped.cfg).AddArgument($sync)
  [void]$ps.BeginInvoke()
  $n = 0; $antes = ''
  do {
    $rodando = $sync.rodando
    $q = $sync.linhas.Count
    $novas = @(if ($q -gt $n) { $sync.linhas.GetRange($n, $q - $n).ToArray() }); $n = $q
    $agora = ($sync.etapas.ToArray() | ForEach-Object { $_.estado }) -join ','
    if ($novas.Count -or $agora -ne $antes) {
      $antes = $agora
      Ponte-Enviar @{ linhas = $novas; etapas = @($sync.etapas.ToArray() | ForEach-Object { @{ id = $_.id; nome = $_.nome; estado = $_.estado } }) }
    }
    if ($rodando) { Start-Sleep -Milliseconds 200 }
  } while ($rodando)
  Ponte-Enviar @{ fim = $true; sucesso = [bool]$sync.sucesso }
  exit 0
}
