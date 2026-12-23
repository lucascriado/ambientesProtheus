# =====================================================================
#  Criador de Ambientes Protheus - motor (deteccao, validacao e criacao)
#  Compativel com Windows PowerShell 5.1
# =====================================================================

$script:ANSI = [Text.Encoding]::GetEncoding(1252)
. (Join-Path $PSScriptRoot 'arte.ps1')

function Q([string]$s) { '"' + ($s -replace '"', '\"') + '"' }
function SetProp($obj, [string]$nome, $valor) { $obj | Add-Member -NotePropertyName $nome -NotePropertyValue $valor -Force }

# ------------------------------------------------------------- deteccao
function Find-Sqlcmd {
  $c = Get-Command sqlcmd.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $raizes = @("$env:ProgramFiles\Microsoft SQL Server", "${env:ProgramFiles(x86)}\Microsoft SQL Server")
  foreach ($r in $raizes) {
    if (Test-Path $r) {
      $f = Get-ChildItem $r -Recurse -Filter SQLCMD.EXE -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
      if ($f) { return $f.FullName }
    }
  }
  return $null
}

function Find-PgBin {
  $r = "$env:ProgramFiles\PostgreSQL"
  if (-not (Test-Path $r)) { return $null }
  $d = Get-ChildItem $r -Directory -ErrorAction SilentlyContinue |
       Where-Object { Test-Path (Join-Path $_.FullName 'bin\psql.exe') } |
       Sort-Object { [double]($_.Name -replace '[^\d\.]', '') } -Descending | Select-Object -First 1
  if ($d) { return (Join-Path $d.FullName 'bin') }
  return $null
}

function Find-7z {
  foreach ($p in @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe")) { if (Test-Path $p) { return $p } }
  return $null
}

# appserver.ini / dbaccess.ini ate 6 niveis abaixo da raiz, sem entrar nas pastas de dados (protheus_data, apo,
# system...), que tem milhares de arquivos e deixavam a deteccao com 20-40s
function Find-Inis([string]$raiz) {
  $pular = '^(protheus_data.*|apo.*|system.*|data|logs?|debug|.*\.d|webapp|web|smartclient.*|node_modules|\.git|bkp.*|backup.*|_.*)$'
  $res = New-Object Collections.ArrayList
  $fila = New-Object Collections.Queue; $fila.Enqueue(@($raiz, 0))
  while ($fila.Count) {
    $x = $fila.Dequeue(); $d = $x[0]; $n = $x[1]
    try {
      foreach ($f in [IO.Directory]::EnumerateFiles($d, '*.ini')) {
        if ([IO.Path]::GetFileName($f) -match '^(appserver|dbaccess)\.ini$') { [void]$res.Add($f) }
      }
      if ($n -ge 6) { continue }
      foreach ($s in [IO.Directory]::EnumerateDirectories($d)) {
        if ([IO.Path]::GetFileName($s) -notmatch $pular) { $fila.Enqueue(@($s, $n + 1)) }
      }
    } catch {}
  }
  return $res
}

function Get-PortasDeclaradas([string]$raiz) {
  $set = @{}
  if ($raiz -and (Test-Path $raiz)) {
    foreach ($f in (Find-Inis $raiz)) {
      foreach ($l in [IO.File]::ReadAllLines($f, $script:ANSI)) {
        if ($l -match '^\s*port\s*=\s*(\d+)') { $set[[int]$Matches[1]] = $f }
      }
    }
  }
  $sj = Join-Path $env:USERPROFILE '.totvsls\servers.json'
  if (Test-Path $sj) {
    try { (Get-Content $sj -Raw -Encoding UTF8 | ConvertFrom-Json).configurations | ForEach-Object { if ($_.port) { $set[[int]$_.port] = 'VS Code: ' + $_.name } } } catch {}
  }
  return $set
}

function Get-PortasEmUso {
  $set = @{}
  try { Get-NetTCPConnection -State Listen -ErrorAction Stop | ForEach-Object { $set[[int]$_.LocalPort] = 'em uso' } } catch {}
  return $set
}

function Detectar([string]$raiz) {
  if (-not $raiz) { $raiz = 'C:\Ambientes' }
  $sql = @(Get-Service -Name 'MSSQLSERVER', 'MSSQL$*' -ErrorAction SilentlyContinue | ForEach-Object {
      $inst = if ($_.Name -eq 'MSSQLSERVER') { 'localhost' } else { 'localhost\' + $_.Name.Substring(6) }
      @{ servico = $_.Name; instancia = $inst; status = [string]$_.Status } })
  $pg = @(Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | ForEach-Object { @{ servico = $_.Name; status = [string]$_.Status } })
  $drivers = @()
  try { $drivers = @(Get-OdbcDriver -Platform '64-bit' -ErrorAction Stop | ForEach-Object { $_.Name }) } catch {}
  $usadas = Get-PortasDeclaradas $raiz
  $emUso = Get-PortasEmUso
  $todas = @{}; foreach ($k in $usadas.Keys) { $todas[$k] = $usadas[$k] }; foreach ($k in $emUso.Keys) { if (-not $todas.ContainsKey($k)) { $todas[$k] = $emUso[$k] } }
  return @{
    computador   = $env:COMPUTERNAME
    usuario      = $env:USERNAME
    raiz         = $raiz
    sqlServer    = $sql
    sqlcmd       = (Find-Sqlcmd)
    postgres     = $pg
    pgBin        = (Find-PgBin)
    driversOdbc  = $drivers
    seteZip      = (Find-7z)
    vscode       = (Test-Path (Join-Path $env:USERPROFILE '.totvsls\servers.json'))
    servicosTotvs = @(Get-Service -Name 'TOTVS*' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
    portasUsadas = @($todas.Keys | Sort-Object | ForEach-Object { @{ porta = $_; onde = $todas[$_] } })
  }
}

# ------------------------------------------------------------- binarios
function Find-Exe([string]$pasta, [string]$exe) {
  if (-not $pasta -or -not (Test-Path $pasta)) { return $null }
  if (Test-Path (Join-Path $pasta $exe)) { return (Join-Path $pasta $exe) }
  $f = Get-ChildItem $pasta -Recurse -Depth 4 -Filter $exe -ErrorAction SilentlyContinue |
       Where-Object { $_.FullName -notmatch '\\debug\\' } | Select-Object -First 1
  if ($f) { return $f.FullName }
  return $null
}

function Get-Versao([string]$exe) {
  try {
    $v = (Get-Item $exe).VersionInfo
    foreach ($x in @($v.ProductVersion, $v.FileVersion)) { if ("$x".Trim()) { return "$x".Trim() } }
  } catch {}
  return ''
}

function Info-Rpo([string]$rpo) {
  $nome = [IO.Path]::GetFileName($rpo).ToLower()
  $ling = 'multi'
  if ($nome -match '^tt[a-z]?([mpes])\d+\.rpo$' -or $nome -match '^ttt([mpes])\d+\.rpo$') {
    switch ($Matches[1]) { 'p' { $ling = 'portuguese' } 'e' { $ling = 'english' } 's' { $ling = 'spanish' } default { $ling = 'multi' } }
  }
  $letra = @{ multi = 'm'; portuguese = 'p'; english = 'e'; spanish = 's' }[$ling]
  return @{ linguagem = $ling; destino = "ttt${letra}120.rpo" }
}

function Inspecionar-Binarios($b) {
  $r = @{}
  $ap = Find-Exe $b.appserver 'appserver.exe'
  $r.appserver = @{ ok = [bool]$ap; exe = $ap; versao = $(if ($ap) { Get-Versao $ap } else { '' }) }
  $db = Find-Exe $b.dbaccess 'dbaccess64.exe'
  $cfg = if ($b.dbaccess) { Find-Exe $b.dbaccess 'dbaccesscfg.exe' } else { $null }
  $r.dbaccess = @{ ok = [bool]$db; exe = $db; cfg = $cfg; versao = $(if ($db) { Get-Versao $db } else { '' }) }
  $r.webapp = @{ ok = ($b.webapp -and (Test-Path $b.webapp)); informado = [bool]$b.webapp }
  $r.webagent = @{ ok = ($b.webagent -and (Test-Path $b.webagent)); informado = [bool]$b.webagent }
  $r.rpo = @{ ok = ($b.rpo -and (Test-Path $b.rpo)) }
  if ($r.rpo.ok) { $i = Info-Rpo $b.rpo; $r.rpo.linguagem = $i.linguagem; $r.rpo.destino = $i.destino; $r.rpo.tamanho = (Get-Item $b.rpo).Length }
  $r.rpoCustom = @{ ok = ($b.rpoCustom -and (Test-Path $b.rpoCustom)); informado = [bool]$b.rpoCustom }
  return $r
}

# ------------------------------------------------------------- banco
function Invoke-Exe([string]$exe, [string]$argumentos, [string]$cwd) {
  $o = [IO.Path]::GetTempFileName(); $e = [IO.Path]::GetTempFileName()
  try {
    $p = @{ FilePath = $exe; ArgumentList = $argumentos; Wait = $true; NoNewWindow = $true; PassThru = $true; RedirectStandardOutput = $o; RedirectStandardError = $e }
    if ($cwd) { $p.WorkingDirectory = $cwd }
    $proc = Start-Process @p
    $saida = ((Get-Content $o -Raw -ErrorAction SilentlyContinue) + (Get-Content $e -Raw -ErrorAction SilentlyContinue))
    return @{ codigo = $proc.ExitCode; saida = ("$saida").Trim() }
  } finally { Remove-Item $o, $e -Force -ErrorAction SilentlyContinue }
}

function SqlArgs($banco) {
  $a = '-S ' + (Q $banco.servidor) + ' -b -h -1 -W'
  if ($banco.authWindows) { $a += ' -E' } else { $a += ' -U ' + (Q $banco.usuario) + ' -P ' + (Q $banco.senha) }
  return $a
}
function Sql($banco, [string]$query) {
  $exe = Find-Sqlcmd
  if (-not $exe) { throw 'sqlcmd nao encontrado (instale as ferramentas de linha de comando do SQL Server).' }
  return Invoke-Exe $exe ((SqlArgs $banco) + ' -Q ' + (Q ("set nocount on; " + $query)))
}
function Pg($banco, [string]$query, [string]$db = 'postgres') {
  $bin = Find-PgBin
  if (-not $bin) { throw 'psql nao encontrado (PostgreSQL nao instalado nesta maquina).' }
  $env:PGPASSWORD = $banco.senha
  return Invoke-Exe (Join-Path $bin 'psql.exe') ('-h ' + (Q $banco.servidor) + ' -p ' + $banco.porta + ' -U ' + (Q $banco.usuario) + ' -d ' + (Q $db) + ' -w -X -tA -v ON_ERROR_STOP=1 -c ' + (Q $query))
}
function Banco-Existe($banco, [string]$nome) {
  if ($banco.tipo -eq 'MSSQL') { $r = Sql $banco "select case when db_id(N'$nome') is null then 'NAO' else 'SIM' end"; return ($r.saida -match 'SIM') }
  $r = Pg $banco "select 'SIM' from pg_database where datname = '$nome'"; return ($r.saida -match 'SIM')
}
function Testar-Banco($banco) {
  try {
    if ($banco.tipo -eq 'MSSQL') { $r = Sql $banco "select 'CONECTOU'" } else { $r = Pg $banco "select 'CONECTOU'" }
    if ($r.saida -match 'CONECTOU') { return @{ ok = $true } }
    return @{ ok = $false; erro = ($r.saida -split "`n" | Select-Object -First 2) -join ' ' }
  } catch { return @{ ok = $false; erro = $_.Exception.Message } }
}

# ------------------------------------------------------------- validacao
function Validar($cfg) {
  $erros = New-Object Collections.ArrayList; $avisos = New-Object Collections.ArrayList
  $nome = "$($cfg.nome)"
  if ($nome -notmatch '^[A-Za-z][A-Za-z0-9_]{1,29}$') { [void]$erros.Add('Nome do ambiente: use letras, numeros e _ (2 a 30 caracteres, comecando por letra).') }
  $dest = Join-Path $cfg.raiz $nome
  if ((Test-Path $dest) -and (Get-ChildItem $dest -Force -ErrorAction SilentlyContinue | Select-Object -First 1)) { [void]$erros.Add("A pasta $dest ja existe e nao esta vazia.") }

  if ($cfg.bin.origem -eq 'arte') {
    $bin = @{}
    if (-not (Arte-TemLogin)) { [void]$erros.Add('Login do ARTE nao configurado (botao "Login do ARTE" no passo Binarios).') }
    else {
      try {
        $trocas = @{}; if ($cfg.bin.appVersao -and -not $cfg.bin.appLocal) { $trocas.appserver = Arte-CaminhoVersao "$($cfg.bin.release)" "$($cfg.bin.appVersao)" }
        if ("$($cfg.bin.rpoOrigem)") { $trocas.rpo = Arte-CaminhoRpo "$($cfg.bin.release)" "$($cfg.bin.rpoOrigem)" }
        $bin.arte = Arte-Info "$($cfg.bin.release)" -trocas $trocas
        $pula = @(); if ($cfg.bin.appLocal) { $pula += 'appserver'; if (Test-Path -LiteralPath (Join-Path $cfg.bin.appLocal 'webapp.dll')) { $pula += 'webapp' } }
        foreach ($k in $bin.arte.Keys) { if ($pula -notcontains $k -and $bin.arte[$k].erro) { [void]$erros.Add("ARTE ($k): $($bin.arte[$k].erro)") } }
        $falta = [int64]0; foreach ($k in $bin.arte.Keys) { if ($pula -notcontains $k -and -not $bin.arte[$k].emCache) { $falta += [int64]$bin.arte[$k].tamanho } }
        if ($falta -gt 0) { [void]$avisos.Add("Serao baixados $(Fmt-MB $falta) do ARTE (o resto ja esta no cache).") }
      } catch { [void]$erros.Add("ARTE: $($_.Exception.Message)") }
    }
    if ($cfg.bin.appLocal -and -not (Test-Path -LiteralPath (Join-Path $cfg.bin.appLocal 'appserver.exe'))) { [void]$erros.Add("appserver.exe nao encontrado na pasta local $($cfg.bin.appLocal).") }
    if ($cfg.bin.rpoCustom -and -not (Test-Path $cfg.bin.rpoCustom)) { [void]$erros.Add('RPO custom informado nao existe.') }
  } else {
    $bin = Inspecionar-Binarios $cfg.bin
    if (-not $bin.appserver.ok) { [void]$erros.Add('appserver.exe nao encontrado na pasta do AppServer.') }
    if (-not $bin.dbaccess.ok) { [void]$erros.Add('dbaccess64.exe nao encontrado na pasta do DBAccess.') }
    elseif (-not $bin.dbaccess.cfg) { [void]$erros.Add('dbaccesscfg.exe nao encontrado no pacote do DBAccess (pasta tools).') }
    if (-not $bin.rpo.ok) { [void]$erros.Add('Arquivo de RPO nao encontrado.') }
    if ($bin.webapp.informado -and -not $bin.webapp.ok) { [void]$erros.Add('webapp.dll informado nao existe.') }
    if (-not $bin.webapp.informado) { [void]$avisos.Add('webapp.dll nao informado: o WebApp so funciona se ele ja estiver na pasta do AppServer.') }
    if ($bin.webagent.informado -and -not $bin.webagent.ok) { [void]$erros.Add('web-agent informado nao existe.') }
    if ($bin.rpoCustom.informado -and -not $bin.rpoCustom.ok) { [void]$erros.Add('RPO custom informado nao existe.') }
  }

  # servicos
  foreach ($s in @("TOTVS-Appserver12-$nome", "TOTVS-DBAccess-$nome")) {
    if ($cfg.opcoes.servicos -and (Get-Service -Name $s -ErrorAction SilentlyContinue)) { [void]$erros.Add("O servico $s ja existe.") }
  }

  # portas
  $declaradas = Get-PortasDeclaradas $cfg.raiz; $emUso = Get-PortasEmUso
  $minhas = @{}
  $lista = @(@('TCP do AppServer', $cfg.portas.tcp), @('WebApp', $cfg.portas.webapp), @('DBAccess', $cfg.portas.dbaccess))
  if ($cfg.opcoes.rest) { foreach ($a in $cfg.ambientes) { $lista += , @("REST de $($a.nome)", $a.restPorta) } }
  foreach ($par in $lista) {
    $p = [int]$par[1]
    if ($p -lt 1 -or $p -gt 65535) { [void]$erros.Add("Porta invalida: $($par[0])."); continue }
    if ($minhas.ContainsKey($p)) { [void]$erros.Add("Porta $p repetida ($($par[0]) e $($minhas[$p]))."); continue }
    $minhas[$p] = $par[0]
    if ($emUso.ContainsKey($p)) { [void]$erros.Add("Porta $p ($($par[0])) ja esta em uso nesta maquina.") }
    elseif ($declaradas.ContainsKey($p)) { [void]$erros.Add("Porta $p ($($par[0])) ja e usada por $($declaradas[$p]).") }
  }

  # ambientes
  if (-not $cfg.ambientes -or @($cfg.ambientes).Count -eq 0) { [void]$erros.Add('Informe pelo menos um ambiente.') }
  $vistos = @{}
  foreach ($a in $cfg.ambientes) {
    foreach ($campo in @('nome', 'alias', 'banco')) {
      if ("$($a.$campo)" -notmatch '^[A-Za-z][A-Za-z0-9_]{0,29}$') { [void]$erros.Add("Ambiente '$($a.nome)': $campo invalido.") }
    }
    foreach ($k in @("amb:$($a.nome)", "alias:$($a.alias)", "db:$($a.banco)")) {
      if ($vistos.ContainsKey($k.ToUpper())) { [void]$erros.Add("Repetido: $k") } else { $vistos[$k.ToUpper()] = 1 }
    }
    if ($a.modo -eq 'backup') {
      if (-not $a.backup -or -not (Test-Path $a.backup)) { [void]$erros.Add("Ambiente '$($a.nome)': arquivo de backup nao encontrado.") }
      elseif ($a.backup -match '\.(7z|rar)$' -and -not (Find-7z)) { [void]$erros.Add('Para .7z/.rar e preciso o 7-Zip instalado.') }
    }
  }

  # banco
  $con = Testar-Banco $cfg.banco
  if (-not $con.ok) { [void]$erros.Add("Nao conectou no banco ($($cfg.banco.tipo) $($cfg.banco.servidor)): $($con.erro)") }
  else {
    foreach ($a in $cfg.ambientes) {
      $existe = Banco-Existe $cfg.banco $a.banco
      if ($a.modo -eq 'existente' -and -not $existe) { [void]$erros.Add("O banco $($a.banco) nao existe (modo 'usar existente').") }
      if ($a.modo -ne 'existente' -and $existe) { [void]$erros.Add("O banco $($a.banco) ja existe. Use 'usar existente' ou outro nome.") }
    }
  }

  # ODBC
  if ($cfg.opcoes.odbc) {
    $drv = Escolher-Driver $cfg.banco.tipo
    if (-not $drv) { [void]$erros.Add("Nenhum driver ODBC 64 bits de $($cfg.banco.tipo) instalado.") }
    foreach ($a in $cfg.ambientes) {
      if (Get-OdbcDsn -Name $a.alias -DsnType System -Platform '64-bit' -ErrorAction SilentlyContinue) { [void]$avisos.Add("O DSN ODBC $($a.alias) ja existe e sera recriado.") }
    }
  }
  if ($cfg.opcoes.vscode -and -not (Test-Path (Join-Path $env:USERPROFILE '.totvsls\servers.json'))) { [void]$avisos.Add('TDS (VS Code) nao encontrado: a etapa do VS Code sera pulada.') }
  if ($cfg.opcoes.totvsMonitor -and -not (Test-Path "$($cfg.opcoes.pastaSmartclient)")) { [void]$erros.Add('Pasta do SmartClient/TOTVS Monitor nao encontrada.') }

  return @{ ok = ($erros.Count -eq 0); erros = @($erros); avisos = @($avisos); binarios = $bin }
}

function Escolher-Driver([string]$tipo) {
  $d = @(); try { $d = @(Get-OdbcDriver -Platform '64-bit' -ErrorAction Stop | ForEach-Object { $_.Name }) } catch {}
  if ($tipo -eq 'MSSQL') { $pref = @('ODBC Driver 18 for SQL Server', 'ODBC Driver 17 for SQL Server', 'SQL Server Native Client 11.0', 'SQL Server') }
  else { $pref = @('PostgreSQL ODBC Driver(ANSI)', 'PostgreSQL ANSI(x64)', 'PostgreSQL ANSI') }
  foreach ($p in $pref) { if ($d -contains $p) { return $p } }
  if ($tipo -ne 'MSSQL') { return ($d | Where-Object { $_ -match 'PostgreSQL' -and $_ -match 'ANSI' } | Select-Object -First 1) }
  return $null
}

# ------------------------------------------------------------- criacao
function Criar-Ambiente($cfg, $sync) {
  $nome = $cfg.nome
  $dest = Join-Path $cfg.raiz $nome
  $tipoDb = $cfg.banco.tipo                       # MSSQL | POSTGRES
  $svcApp = "TOTVS-Appserver12-$nome"; $svcDb = "TOTVS-DBAccess-$nome"
  $dirApp = Join-Path $dest 'Protheus\bin\appserver'
  $dirApo = Join-Path $dest 'Protheus\apo'
  $dirDb = Join-Path $dest 'TotvsDbaccess\windows'
  $multi = @($cfg.ambientes).Count -gt 1
  $etapas = $sync.etapas

  function L([string]$msg, [string]$k = '') { [void]$sync.linhas.Add(@{ t = (Get-Date).ToString('HH:mm:ss'); l = $msg; k = $k }) }
  function Etapa([string]$id, [string]$estado) { foreach ($e in $etapas) { if ($e.id -eq $id) { $e.estado = $estado } } }
  function DataDir($a) { if ($multi) { Join-Path $dest ('protheus_data_' + $a.nome.ToLower()) } else { Join-Path $dest 'protheus_data' } }
  function Copia([string]$de, [string]$para, [string]$extra = '') {
    New-Item -ItemType Directory -Force -Path $para | Out-Null
    $r = Invoke-Exe 'robocopy.exe' ((Q $de) + ' ' + (Q $para) + ' /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP ' + $extra)
    if ($r.codigo -ge 8) { throw "Falha ao copiar $de -> $para : $($r.saida)" }
  }
  function Extrai([string]$arq, [string]$exts, [string]$pastaTmp) {
    if ($arq -notmatch '\.(zip|7z|rar)$') { return $arq }
    if (Test-Path $pastaTmp) { Remove-Item $pastaTmp -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $pastaTmp | Out-Null
    L "Extraindo $([IO.Path]::GetFileName($arq))..."
    $z = Find-7z
    if ($z) { $r = Invoke-Exe $z ('x -y -bso0 -o' + (Q $pastaTmp) + ' ' + (Q $arq)); if ($r.codigo -ge 2) { throw "Falha ao extrair: $($r.saida)" } }
    else { Expand-Archive -Path $arq -DestinationPath $pastaTmp -Force }
    $f = Get-ChildItem $pastaTmp -Recurse -File | Where-Object { $exts -split ' ' -contains $_.Extension.TrimStart('.').ToLower() } | Select-Object -First 1
    if (-not $f) { throw "Nenhum arquivo ($exts) dentro de $arq" }
    return $f.FullName
  }
  $etapaAtual = ''
  function Rodar([string]$id, [scriptblock]$bloco) {
    if (-not $sync.continuar) { Etapa $id 'pulado'; return }
    $script:etapaAtual = $id
    Etapa $id 'executando'
    try {
      $res = & $bloco
      if ($res -eq 'pulado') { Etapa $id 'pulado' } else { Etapa $id 'ok' }
    } catch {
      Etapa $id 'erro'
      L ("ERRO: " + $_.Exception.Message) 'e'
      $sync.continuar = $false
    }
  }

  $sync.continuar = $true
  $arte = ($cfg.bin.origem -eq 'arte')
  $dic = @{}
  L ">>> Criando o ambiente $nome em $dest" 'h'

  # 0 ---------------------------------------------------------- download do ARTE
  Rodar 'download' {
    if (-not $arte) { return 'pulado' }
    $rel = "$($cfg.bin.release)"
    L "Baixando a release $rel do ARTE (cache em $script:ARTE_CACHE)..."
    $local = "$($cfg.bin.appLocal)".TrimEnd('\')
    $dllLocal = $local -and (Test-Path -LiteralPath (Join-Path $local 'webapp.dll'))
    $itens = @('dbaccess', 'webagent', 'rpo', 'dicionario', 'help', 'menus')
    if (-not $local) { $itens += 'appserver' }; if (-not $dllLocal) { $itens += 'webapp' }
    $verApp = if ($local) { '' } else { "$($cfg.bin.appVersao)" }
    $trocas = @{}; if ($verApp) { $trocas.appserver = Arte-CaminhoVersao $rel $verApp; L "AppServer escolhido: $verApp" 's' }
    if ("$($cfg.bin.rpoOrigem)") { $trocas.rpo = Arte-CaminhoRpo $rel "$($cfg.bin.rpoOrigem)"; L "RPO da automacao: $($trocas.rpo)" 's' }
    $p = Arte-Pacote $rel $itens { param($m) L $m } $trocas
    if ($verApp) { [void](Conferir-Versao $p.appserver.pasta $verApp) }
    SetProp $cfg.bin 'appserver' $(if ($local) { $local } else { $p.appserver.pasta })
    SetProp $cfg.bin 'dbaccess' $p.dbaccess.pasta
    SetProp $cfg.bin 'rpo' $p.rpo.arquivo
    if ($local) { L "AppServer da pasta local $local (sem os INIs, logs e RPOs dela)$(if ($dllLocal) { ', com a webapp.dll dela' })" 's' }
    $dll = if ($dllLocal) { $null } else { Get-ChildItem $p.webapp.pasta -Recurse -Filter webapp.dll | Select-Object -First 1 }
    SetProp $cfg.bin 'webapp' $(if ($dll) { $dll.FullName } else { '' })
    $wa = Get-ChildItem $p.webagent.pasta -Recurse -File -Include *.exe, *.msi | Select-Object -First 1
    SetProp $cfg.bin 'webagent' $(if ($wa) { $wa.FullName } else { '' })
    foreach ($k in @('dicionario', 'help', 'menus')) { $dic[$k] = $p[$k].pasta }
    $versoes = @('appserver', 'dbaccess', 'webapp', 'webagent') | Where-Object { $p[$_] } | ForEach-Object { "$_ $($p[$_].info.versao)" }
    L "Versoes: $($versoes -join ' | ')"
    L "RPO D-1 de $($p.rpo.info.data)" 's'
    $dic.rpoData = $p.rpo.info.data
  }
  $bin = Inspecionar-Binarios $cfg.bin

  # 1 ---------------------------------------------------------- pastas e binarios
  Rodar 'pastas' {
    L 'Copiando o AppServer...'
    Copia (Split-Path $bin.appserver.exe) $dirApp ((Args-Lixo | ForEach-Object { if ($_ -like '/*') { $_ } else { Q $_ } }) -join ' ')
    Get-ChildItem $dirApp -Filter appserver.ini -ErrorAction SilentlyContinue | Remove-Item -Force
    if ($cfg.bin.webapp) { L 'Copiando webapp.dll...'; Copy-Item $cfg.bin.webapp (Join-Path $dirApp 'webapp.dll') -Force }
    if ($cfg.bin.webagent) {
      $wa = Join-Path $dest 'Protheus\bin\web-agent'
      L 'Copiando o web-agent...'
      if ((Get-Item $cfg.bin.webagent).PSIsContainer) { Copia $cfg.bin.webagent $wa } else { New-Item -ItemType Directory -Force -Path $wa | Out-Null; Copy-Item $cfg.bin.webagent $wa -Force }
    }
    L 'Copiando o DBAccess...'
    Copia (Split-Path $bin.dbaccess.exe) $dirDb
    Get-ChildItem $dirDb -Filter dbaccess.ini -ErrorAction SilentlyContinue | Remove-Item -Force
    Remove-Item (Join-Path $dirApp '.extraido'), (Join-Path $dirDb '.extraido') -Force -ErrorAction SilentlyContinue
    # dbaccesscfg pode estar fora da pasta do exe no pacote: garante tools\dbaccesscfg.exe
    if (-not (Find-Exe $dirDb 'dbaccesscfg.exe')) { Copia (Split-Path $bin.dbaccess.cfg) (Join-Path $dirDb 'tools') }
    L "Copiando o RPO como $($bin.rpo.destino) (linguagem $($bin.rpo.linguagem))..."
    New-Item -ItemType Directory -Force -Path $dirApo | Out-Null
    Copy-Item $cfg.bin.rpo (Join-Path $dirApo $bin.rpo.destino) -Force
    # o custom.rpo existe sempre: sem um informado, nasce vazio (0 byte), como nas bases feitas a mao
    $rpoCustom = Join-Path $dirApo 'custom.rpo'
    if ($cfg.bin.rpoCustom) { Copy-Item $cfg.bin.rpoCustom $rpoCustom -Force }
    elseif (-not (Test-Path $rpoCustom)) { New-Item -ItemType File -Path $rpoCustom | Out-Null }
    foreach ($a in $cfg.ambientes) {
      $sys = Join-Path (DataDir $a) 'system'
      New-Item -ItemType Directory -Force -Path $sys | Out-Null
      if ($dic.dicionario) {
        $load = Join-Path (DataDir $a) 'systemload'
        New-Item -ItemType Directory -Force -Path $load | Out-Null
        L "$($a.nome): dicionario e helps em systemload, menus em system..."
        foreach ($k in @('dicionario', 'help')) { Get-ChildItem $dic[$k] -File -Recurse | Where-Object Name -ne '.extraido' | Copy-Item -Destination $load -Force }
        Get-ChildItem $dic.menus -File -Recurse | Where-Object Name -ne '.extraido' | Copy-Item -Destination $sys -Force
      }
    }
    Garantir-Permissao $dest { param($m) L $m }
    L 'Estrutura criada.' 's'
  }

  # 2 ---------------------------------------------------------- bancos
  Rodar 'banco' {
    foreach ($a in $cfg.ambientes) {
      if ($a.modo -eq 'existente') { L "$($a.banco): usando o banco existente."; continue }
      if ($tipoDb -eq 'MSSQL') {
        if ($a.modo -eq 'vazio') {
          L "Criando o banco $($a.banco) (Latin1_General_BIN)..."
          $r = Sql $cfg.banco "CREATE DATABASE [$($a.banco)] COLLATE Latin1_General_BIN"
          if ($r.codigo -ne 0) { throw $r.saida }
        } else {
          $arq = Extrai $a.backup 'bak' (Join-Path $env:TEMP "criador_$($a.banco)")
          $r = Sql $cfg.banco "select cast(SERVERPROPERTY('InstanceDefaultDataPath') as nvarchar(400))"
          $dataPath = ($r.saida -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 1).Trim()
          $r = Invoke-Exe (Find-Sqlcmd) ((SqlArgs $cfg.banco) + ' -s "|" -Q ' + (Q "set nocount on; RESTORE FILELISTONLY FROM DISK = N'$arq'"))
          if ($r.codigo -ne 0) { throw $r.saida }
          $moves = ''; $nd = 0; $nl = 0
          foreach ($l in ($r.saida -split "`r?`n")) {
            $c = $l.Split('|'); if ($c.Count -lt 3) { continue }
            if ($c[2] -eq 'L') { $nl++; $d = Join-Path $dataPath ("$($a.banco)_log" + $(if ($nl -gt 1) { $nl } else { '' }) + '.ldf') }
            else { $nd++; $d = Join-Path $dataPath ("$($a.banco)" + $(if ($nd -gt 1) { "_$nd.ndf" } else { '.mdf' })) }
            $moves += ", MOVE N'$($c[0])' TO N'$d'"
          }
          L "Restaurando $($a.banco) a partir de $([IO.Path]::GetFileName($arq)) (pode levar alguns minutos)..."
          $r = Sql $cfg.banco "RESTORE DATABASE [$($a.banco)] FROM DISK = N'$arq' WITH REPLACE, STATS = 10$moves"
          if ($r.codigo -ne 0) { throw $r.saida }
          if ($arq -ne $a.backup) { Remove-Item (Join-Path $env:TEMP "criador_$($a.banco)") -Recurse -Force -ErrorAction SilentlyContinue }
        }
      } else {
        L "Criando o banco $($a.banco) (WIN1252 / C)..."
        $r = Pg $cfg.banco "CREATE DATABASE `"$($a.banco)`" ENCODING 'WIN1252' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0"
        if ($r.codigo -ne 0) { throw $r.saida }
        if ($a.modo -eq 'backup') {
          $arq = Extrai $a.backup 'dump backup sql' (Join-Path $env:TEMP "criador_$($a.banco)")
          L "Importando $([IO.Path]::GetFileName($arq)) em $($a.banco) (pode levar alguns minutos)..."
          $bin2 = Find-PgBin; $env:PGPASSWORD = $cfg.banco.senha
          $con = '-h ' + (Q $cfg.banco.servidor) + ' -p ' + $cfg.banco.porta + ' -U ' + (Q $cfg.banco.usuario) + ' -d ' + (Q $a.banco) + ' -w'
          if ($arq -match '\.sql$') { $r = Invoke-Exe (Join-Path $bin2 'psql.exe') ($con + ' -q -X -f ' + (Q $arq)) }
          else { $r = Invoke-Exe (Join-Path $bin2 'pg_restore.exe') ($con + ' --no-owner --no-privileges -j 4 ' + (Q $arq)) }
          if ($r.codigo -ne 0) { L "AVISO: a importacao terminou com avisos: $(($r.saida -split "`n" | Select-Object -Last 3) -join ' ')" 'w' }
          if ($arq -ne $a.backup) { Remove-Item (Join-Path $env:TEMP "criador_$($a.banco)") -Recurse -Force -ErrorAction SilentlyContinue }
        }
      }
      L "$($a.banco) pronto." 's'
    }
  }

  # 3 ---------------------------------------------------------- ODBC
  Rodar 'odbc' {
    if (-not $cfg.opcoes.odbc) { return 'pulado' }
    $drv = Escolher-Driver $tipoDb
    if (-not $drv) { throw "Driver ODBC de $tipoDb nao instalado." }
    foreach ($a in $cfg.ambientes) {
      Remove-OdbcDsn -Name $a.alias -DsnType System -Platform '64-bit' -ErrorAction SilentlyContinue
      if ($tipoDb -eq 'MSSQL') {
        $props = @("Server=$($cfg.banco.servidor)", "Database=$($a.banco)", 'TrustServerCertificate=Yes', 'Trusted_Connection=No', "Description=$($a.alias)")
      } else {
        $props = @("Servername=$($cfg.banco.servidor)", "Port=$($cfg.banco.porta)", "Database=$($a.banco)", "Username=$($cfg.banco.usuario)",
          "Password=$($cfg.banco.senha)", 'SSLmode=disable', "Description=Conexao $($a.alias)", 'UniqueIndex=1', 'UnknownSizes=2',
          'TextAsLongVarchar=1', 'BoolsAsChar=1', 'MaxVarcharSize=255', 'MaxLongVarcharSize=2000', 'UpdatableCursors=1',
          'ByteaAsLongVarBinary=1', 'UseServerSidePrepare=1', 'LFConversion=1')
      }
      Add-OdbcDsn -Name $a.alias -DsnType System -Platform '64-bit' -DriverName $drv -SetPropertyValue $props | Out-Null
      L "DSN $($a.alias) criado ($drv)." 's'
    }
  }

  # 4 ---------------------------------------------------------- dbaccess.ini
  Rodar 'dbaccess' {
    $cfgExe = Find-Exe $dirDb 'dbaccesscfg.exe'
    $ini = Join-Path $dirDb 'dbaccess.ini'
    if (Test-Path $ini) { Remove-Item $ini -Force }
    $geral = "Port=$($cfg.portas.dbaccess);MAXSTRINGSIZE=10;LicenseServer=;LicensePort=0"
    foreach ($a in $cfg.ambientes) {
      L "dbaccesscfg: alias $($a.alias) ($tipoDb)..."
      $r = Invoke-Exe $cfgExe ('-u ' + (Q $cfg.banco.usuario) + ' -p ' + (Q $cfg.banco.senha) + " -d $tipoDb -a " + (Q $a.alias) + ' -g ' + (Q $geral)) $dirDb
      if (-not (Test-Path $ini) -or $r.saida -notmatch 'success') { throw "dbaccesscfg falhou: $($r.saida)" }
    }
    # [Service] anexado preservando os bytes da senha criptografada
    $nl = if ([IO.File]::ReadAllText($ini, $script:ANSI).Contains("`r`n")) { "`r`n" } else { "`n" }
    $extra = "$nl[Service]${nl}Name=$svcDb${nl}DisplayName=$svcDb$nl"
    $fs = [IO.File]::Open($ini, 'Append'); $b = $script:ANSI.GetBytes($extra); $fs.Write($b, 0, $b.Length); $fs.Close()
    L "dbaccess.ini gerado (porta $($cfg.portas.dbaccess))." 's'
  }

  # 5 ---------------------------------------------------------- monitores
  Rodar 'monitor' {
    $feito = $false
    if ($cfg.opcoes.dbmonitor) {
      [IO.File]::WriteAllText((Join-Path $dirDb 'dbmonitor.ini'), "[Monitor]`r`nServer=localhost`r`nPort=$($cfg.portas.dbaccess)`r`n", $script:ANSI)
      L 'dbmonitor.ini gerado.' 's'; $feito = $true
    }
    if ($cfg.opcoes.totvsMonitor) {
      $pasta = $cfg.opcoes.pastaSmartclient
      $inis = @('smartclient.ini', 'totvsmonitor.ini', 'tmonitor.ini') | ForEach-Object { Join-Path $pasta $_ } | Where-Object { Test-Path $_ }
      if (-not $inis) { $inis = @(Join-Path $pasta 'smartclient.ini') }
      foreach ($i in $inis) {
        $txt = if (Test-Path $i) { [IO.File]::ReadAllText($i, $script:ANSI) } else { '' }
        if ($txt -match "(?im)^\[$([regex]::Escape($nome))\]") { L "$([IO.Path]::GetFileName($i)): conexao $nome ja existe." 'w'; continue }
        Copy-Item $i "$i.bak_$(Get-Date -Format yyyyMMdd_HHmmss)" -ErrorAction SilentlyContinue
        $sec = "`r`n[$nome]`r`nServer=localhost`r`nPort=$($cfg.portas.tcp)`r`n"
        [IO.File]::AppendAllText($i, $sec, $script:ANSI)
        L "Conexao $nome (localhost:$($cfg.portas.tcp)) adicionada em $i." 's'
      }
      $feito = $true
    }
    if (-not $feito) { return 'pulado' }
  }

  # 6 ---------------------------------------------------------- appserver.ini
  Rodar 'appserver' {
    $sb = New-Object Text.StringBuilder
    function A([string]$s = '') { [void]$sb.Append($s + "`r`n") }
    # a partir da 2610 (AppServer 26.x) os arquivos locais sao SQLITE; antes, CTREE
    $rel = [int]("0" + $(if ($cfg.bin.origem -eq 'arte') { "$($cfg.bin.release)" } else { '' }))
    $sqlite = $rel -ge 2610
    foreach ($a in $cfg.ambientes) {
      A ';====================================================================='
      A "; AMBIENTE $($a.nome)"
      A ';====================================================================='
      A "[$($a.nome)]"
      A "SourcePath=$dirApo"
      A "RootPath=$(DataDir $a)"
      A 'StartPath=\system\'
      A "RpoCustom=$dirApo\custom.rpo"
      A 'x2_path='
      A 'RpoDb=top'
      A "RpoLanguage=$($bin.rpo.linguagem)"
      A 'RpoVersion=120'
      A $(if ($sqlite) { 'LocalFiles=SQLITE' } else { 'LocalFiles=CTREE' })
      A 'Trace=0'
      A 'localdbextension=.dtc'
      A 'StartSysInDB=1'
      A 'topmemomega=50'
      A "DBDataBase=$tipoDb"
      A "DBAlias=$($a.alias)"
      A 'DBServer=localhost'
      A "DBPort=$($cfg.portas.dbaccess)"
      A ('Specialkey=' + ($a.nome -replace '_', ''))
      A
    }
    A '[GENERAL]'
    A 'BuildKillUsers=1'
    A "App_environment=$($cfg.ambientes[0].nome)"
    A 'canrunjobs=1'
    A 'CANACCEPTFSREMOTE=1'
    A 'CHECKSPECIALKEY=1'
    if (-not $sqlite) { A 'CTREEMODE=LOCAL' }
    A 'MAXSTRINGSIZE=50'
    A 'CONSOLELOG=1'
    A 'DEBUGTHREADUSEDMEMORY=0'
    A 'ServerMemoryInfo=0'
    A 'SHOWFULLLOG=0'
    A 'LogTimeStamp=0'
    A 'ConsoleFile="file"'
    A
    A '[Drivers]'; A 'Active=TCP'; A 'MultiProtocolPort = 1'; A 'MultiProtocolPortSecure = 0'; A
    A '[TCP]'; A 'TYPE=TCPIP'; A "Port=$($cfg.portas.tcp)"; A
    A '[Service]'; A "Name=$svcApp"; A "DisplayName=TOTVS | Appserver 12 - $nome"; A "Description=TOTVS AppServer - Ambiente $nome"; A
    A '[LICENSECLIENT]'; A "server=$($cfg.licenca.servidor)"; A "port=$($cfg.licenca.porta)"; A
    A '[WEBAPP]'; A "port=$($cfg.portas.webapp)"; A
    A '[WebApp/webapp]'; A 'MPP='; A
    # WebMonitor ligado com porta propria, como nas bases 2610 que sobem (R2610 / Base_Congelada)
    $oc = Get-PortasDeclaradas $cfg.raiz; foreach ($k in (Get-PortasEmUso).Keys) { $oc[$k] = 1 }
    foreach ($k in @($cfg.portas.tcp, $cfg.portas.webapp, $cfg.portas.dbaccess)) { $oc[[int]$k] = 1 }
    foreach ($a in $cfg.ambientes) { if ($a.restPorta) { $oc[[int]$a.restPorta] = 1 } }
    $pWm = 28250; while ($oc.ContainsKey($pWm)) { $pWm++ }
    A '[WEBMONITOR]'; A 'ENABLE=1'; A "Port=$pWm"; A
    A '[SSLCONFIGURE]'; A 'SSL2=1'; A 'SSL3=1'; A 'VERBOSE=0'; A 'TLS1=0'; A 'TLS1_0=1'; A 'TLS1_1=1'; A 'TLS1_2=1'; A
    if ($cfg.opcoes.rest) {
      # mesmo formato da Base_Congelada (2610, REST no ar): [HTTPREST]/[HTTPURI] para o 1o ambiente;
      # os demais ganham o sufixo _<ambiente>
      $nomes = @(); $i = 0
      foreach ($a in $cfg.ambientes) { $suf = if ($i) { "_$($a.nome)" } else { '' }; $nomes += , @($a, "HTTPREST$suf", "HTTPURI$suf"); $i++ }
      A '[OnStart]'; A 'jobs=httpjob'; A 'RefreshRate=30'; A
      A '[httpjob]'; A 'main=http_start'; A "environment=$($cfg.ambientes[0].nome)"; A
      A '[HTTPV11]'; A 'Enable=1'; A ('Sockets=' + (($nomes | ForEach-Object { $_[1] }) -join ',')); A
      foreach ($n in $nomes) {
        $a = $n[0]
        A ";--------------------------- REST $($a.nome) ----------------------------"
        A "[$($n[1])]"; A "Port=$($a.restPorta)"; A "URIs=$($n[2])"; A 'Security=1'; A 'IPsBind='; A
        A "[$($n[2])]"; A 'URL=/rest'; A 'PrepareIn=all'; A 'Instances=1,1'; A 'Stateless=1'; A 'CORSEnable=1'
        A "Environment=$($a.nome)"; A 'AllowOrigin=*'; A
      }
    }
    [IO.File]::WriteAllText((Join-Path $dirApp 'appserver.ini'), $sb.ToString(), $script:ANSI)
    L "appserver.ini gerado (TCP $($cfg.portas.tcp), WebApp em http://localhost:$($cfg.portas.tcp)/webapp)." 's'
  }

  # 7 ---------------------------------------------------------- servicos
  Rodar 'servicos' {
    if (-not $cfg.opcoes.servicos) { return 'pulado' }
    L "Instalando $svcDb..."
    $r = Invoke-Exe (Join-Path $dirDb 'dbaccess64.exe') '-install' $dirDb
    Start-Sleep 1
    if (-not (Get-Service $svcDb -ErrorAction SilentlyContinue)) { throw "Servico $svcDb nao foi criado: $($r.saida)" }
    L "Instalando $svcApp..."
    $r = Invoke-Exe (Join-Path $dirApp 'appserver.exe') '-install' $dirApp
    Start-Sleep 1
    if (-not (Get-Service $svcApp -ErrorAction SilentlyContinue)) { throw "Servico $svcApp nao foi criado: $($r.saida)" }
    Set-Service $svcDb -StartupType $cfg.opcoes.inicioServico
    Set-Service $svcApp -StartupType $cfg.opcoes.inicioServico
    L "Servicos instalados (inicio $($cfg.opcoes.inicioServico))." 's'
  }

  # 8 ---------------------------------------------------------- VS Code (TDS)
  Rodar 'vscode' {
    if (-not $cfg.opcoes.vscode) { return 'pulado' }
    $sj = Join-Path $env:USERPROFILE '.totvsls\servers.json'
    if (-not (Test-Path $sj)) { L 'TDS nao encontrado (servers.json) - etapa pulada.' 'w'; return 'pulado' }
    Copy-Item $sj "$sj.bak_$(Get-Date -Format yyyyMMdd_HHmmss)"
    $json = Get-Content $sj -Raw -Encoding UTF8 | ConvertFrom-Json
    $lista = @($json.configurations | Where-Object { $_.name -ne $nome })
    $id = -join ((48..57) + (97..122) | Get-Random -Count 30 | ForEach-Object { [char]$_ })
    $novo = [pscustomobject]@{
      id = $id; type = 'totvs_server_protheus'; name = $nome; port = [int]$cfg.portas.tcp; address = 'localhost'
      buildVersion = ''; secure = $false; includes = @($cfg.opcoes.includes); environments = @($cfg.ambientes | ForEach-Object { $_.nome })
      username = 'admin'; environment = $cfg.ambientes[0].nome; patchGenerateDir = 'c:\patchs'
    }
    $json.configurations = @($lista + $novo)
    [IO.File]::WriteAllText($sj, ($json | ConvertTo-Json -Depth 50), (New-Object Text.UTF8Encoding $false))
    L "Servidor $nome adicionado no TDS (localhost:$($cfg.portas.tcp), includes $($cfg.opcoes.includes))." 's'
  }

  # 9 ---------------------------------------------------------- iniciar
  Rodar 'iniciar' {
    if (-not ($cfg.opcoes.servicos -and $cfg.opcoes.iniciar)) { return 'pulado' }
    L "Iniciando $svcDb..."; Start-Service $svcDb; Start-Sleep 3
    L "Iniciando $svcApp..."; Start-Service $svcApp
    L "Aguardando o AppServer na porta $($cfg.portas.tcp)..."
    $ok = $false
    for ($i = 0; $i -lt 60; $i++) {
      $c = New-Object Net.Sockets.TcpClient
      try { $c.Connect('127.0.0.1', [int]$cfg.portas.tcp); $ok = $true; break } catch { Start-Sleep 2 } finally { $c.Close() }
    }
    if (-not $ok) { throw "O AppServer nao abriu a porta $($cfg.portas.tcp). Veja o console.log em $dirApp." }
    L 'AppServer no ar.' 's'
  }

  # 10 --------------------------------------------------------- ficha
  Rodar 'ficha' {
    $f = New-Object Text.StringBuilder
    [void]$f.AppendLine("AMBIENTE $nome - criado em $(Get-Date -Format 'dd/MM/yyyy HH:mm') por $env:USERNAME")
    [void]$f.AppendLine("Pasta ........... $dest")
    if ($arte) { [void]$f.AppendLine("Release ......... 12.1.$($cfg.bin.release) (ARTE, RPO D-1 de $($dic.rpoData))") }
    [void]$f.AppendLine("AppServer ....... $($bin.appserver.versao)  TCP $($cfg.portas.tcp)  servico $svcApp")
    [void]$f.AppendLine("WebApp .......... http://localhost:$($cfg.portas.tcp)/webapp  (porta multiprotocolo; [WEBAPP] $($cfg.portas.webapp) so vale p/ AppServer antigo)")
    [void]$f.AppendLine("DBAccess ........ $($bin.dbaccess.versao)  porta $($cfg.portas.dbaccess)  servico $svcDb")
    [void]$f.AppendLine("Banco ........... $tipoDb em $($cfg.banco.servidor)")
    [void]$f.AppendLine("Licenca ......... $($cfg.licenca.servidor):$($cfg.licenca.porta)")
    foreach ($a in $cfg.ambientes) {
      $rest = if ($cfg.opcoes.rest) { "  REST http://localhost:$($a.restPorta)/rest" } else { '' }
      [void]$f.AppendLine("Ambiente ........ $($a.nome)  alias $($a.alias)  banco $($a.banco)  dados $(DataDir $a)$rest")
    }
    [IO.File]::WriteAllText((Join-Path $dest "AMBIENTE_$nome.txt"), $f.ToString(), $script:ANSI)
    L "Ficha gravada em $dest\AMBIENTE_$nome.txt" 's'
  }

  $sync.sucesso = [bool]$sync.continuar
  if ($sync.sucesso) { L "<<< Ambiente $nome criado com sucesso." 's' } else { L '<<< A criacao parou por causa do erro acima. O que ja foi feito continua no lugar; veja o log.' 'e' }
  $sync.fim = $true
}
