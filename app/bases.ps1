# =====================================================================
#  Minhas bases: descoberta pelos INIs de uma pasta e operacoes
#  (subir como servico ou console, desligar, RPO D-1, binarios, base limpa)
#  Depende de motor.ps1 (Find-Inis) e arte.ps1 (Ler-Ini, Rpo-*, Binarios-*).
# =====================================================================
$script:BASES_CFG = Join-Path $env:APPDATA 'CriadorAmbientes\bases.json'

function Bases-Config {
  $c = @{ pasta = ''; releases = @{}; dbaccess = @{}; webagents = @() }
  if (Test-Path $script:BASES_CFG) {
    try {
      $j = [IO.File]::ReadAllText($script:BASES_CFG) | ConvertFrom-Json
      if ($j.pasta) { $c.pasta = "$($j.pasta)" }
      if ($j.releases) { foreach ($p in $j.releases.PSObject.Properties) { $c.releases[$p.Name] = "$($p.Value)" } }
      if ($j.dbaccess) { foreach ($p in $j.dbaccess.PSObject.Properties) { $c.dbaccess[$p.Name] = "$($p.Value)" } }
      if ($j.webagents) { $c.webagents = @($j.webagents | ForEach-Object { "$_" }) }
    } catch {}
  }
  return $c
}
function Bases-Salvar($c) {
  New-Item -ItemType Directory -Force -Path (Split-Path $script:BASES_CFG) | Out-Null
  [IO.File]::WriteAllText($script:BASES_CFG, (@{ pasta = $c.pasta; releases = $c.releases; dbaccess = $c.dbaccess; webagents = @($c.webagents) } | ConvertTo-Json -Depth 5))
}

# portas em escuta na maquina (instantaneo; conectar numa porta fechada demora ~1 s no Windows)
function Portas-Escutando {
  $h = @{}
  foreach ($e in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) { $h[$e.Port] = $true }
  return $h
}
function Porta-Aberta([int]$p) {
  if (-not $p) { return $false }
  return [bool](Portas-Escutando)[$p]
}
function Exe-Rodando([string]$exe) {
  # caminho vazio = processo de outro usuario que nao da para ler: na duvida, conta como rodando
  return [bool](@(Get-CimInstance Win32_Process -Filter "Name='$([IO.Path]::GetFileName($exe))'" -ErrorAction SilentlyContinue | Where-Object { -not $_.ExecutablePath -or (Mesma-Pasta $_.ExecutablePath $exe) }).Count)
}
# Com $exe: desiste logo se o processo sumir (console fechado na mao, servico caiu), em vez de esperar o tempo todo
function Esperar-Porta([int]$p, [int]$seg, [string]$exe = '', [string]$quem = 'o processo') {
  $sumiu = 0
  for ($i = 0; $i -lt $seg; $i++) {
    if (Porta-Aberta $p) { return $true }
    if ($exe -and $i -ge 5 -and ($i % 2) -eq 0) {
      if (Exe-Rodando $exe) { $sumiu = 0 } else { $sumiu++ }
      if ($sumiu -ge 2) { throw "$quem fechou antes de abrir a porta $p (janela fechada ou o processo caiu)." }
    }
    Start-Sleep 1
  }
  return $false
}
function Mesma-Pasta([string]$a, [string]$b) {
  if (-not $a -or -not $b) { return $false }
  return ($a.TrimEnd('\').ToLower() -eq $b.TrimEnd('\').ToLower())
}
function Exe-Do-Servico([string]$pathName) {
  $p = "$pathName".Trim()
  if (-not $p) { return '' }
  if ($p.StartsWith('"')) { return $p.Substring(1, $p.IndexOf('"', 1) - 1) }
  return ($p -split '\s+')[0]
}
function Valor($sec, [string]$s, [string]$k) {
  if ($sec.Contains($s) -and $sec[$s].ContainsKey($k)) { return $sec[$s][$k] }
  foreach ($n in $sec.Keys) { if ($n -eq $s -and $sec[$n].ContainsKey($k)) { return $sec[$n][$k] } }
  return ''
}
function Secao($sec, [string]$s) { foreach ($n in $sec.Keys) { if ($n -eq $s) { return $sec[$n] } }; return $null }

# ------------------------------------------------------------- descoberta
function Descobrir-Bases([string]$pasta) {
  if (-not $pasta -or -not (Test-Path $pasta)) { return @() }
  $cfg = Bases-Config
  $inis = @(Find-Inis $pasta)
  # pastas de DBAccess indicadas por base (podem ficar fora da pasta das bases)
  foreach ($d in $cfg.dbaccess.Values) {
    $fi = Join-Path $d 'dbaccess.ini'
    if ((Test-Path -LiteralPath $fi) -and -not ($inis | Where-Object { Mesma-Pasta $_ $fi })) { $inis += $fi }
  }
  $nomesIni = @{}
  foreach ($f in $inis) { $n = Valor (Ler-Ini $f) 'Service' 'name'; if ($n) { $nomesIni[$n.ToLower()] = $true } }
  # servicos: Get-Service + ImagePath do registro so dos nomes citados nos INIs (Win32_Service e lento)
  $svcs = @{}
  foreach ($s in Get-Service -ErrorAction SilentlyContinue) {
    if (-not $nomesIni.ContainsKey($s.Name.ToLower())) { continue }
    $ip = (Get-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$($s.Name)" -Name ImagePath -ErrorAction SilentlyContinue).ImagePath
    if ($ip -notmatch '(?i)appserver|dbaccess') { continue }
    $svcs[$s.Name.ToLower()] = @{ nome = $s.Name; exe = (Exe-Do-Servico $ip); estado = "$($s.Status)" }
  }
  $procs = @(Get-Process appserver, dbaccess64 -ErrorAction SilentlyContinue | ForEach-Object { @{ ExecutablePath = $_.Path; ProcessId = $_.Id } })

  # DBAccess
  $dbas = @()
  foreach ($f in $inis | Where-Object { $_ -match '\\dbaccess\.ini$' }) {
    $dir = Split-Path $f
    if (-not (Test-Path (Join-Path $dir 'dbaccess64.exe'))) { continue }
    $sec = Ler-Ini $f
    $nome = Valor $sec 'Service' 'name'
    $sv = if ($nome) { $svcs[$nome.ToLower()] } else { $null }
    $exe = Join-Path $dir 'dbaccess64.exe'
    $proc = @($procs | Where-Object { Mesma-Pasta $_.ExecutablePath $exe })
    $envs = @{}
    foreach ($n in $sec.Keys) { if ($n -match '^([^/]+)/(.+)$') { $envs[$Matches[2].ToLower()] = @{ tipo = $Matches[1].ToUpper(); alias = $Matches[2]; s = $sec[$n] } } }
    $dbas += @{
      ini = $f; dir = $dir; exe = $exe; porta = [int]("0" + (Valor $sec 'General' 'port')); servico = $nome
      servicoExiste = [bool]$sv; servicoRodando = [bool]($sv -and $sv.estado -eq 'Running' -and (Mesma-Pasta $sv.exe $exe))
      pids = @($proc | ForEach-Object { $_.ProcessId }); envs = $envs
    }
  }

  $vistos = @{}; $lista = @()
  foreach ($f in $inis | Where-Object { $_ -match '\\appserver\.ini$' }) {
    $dir = Split-Path $f
    $exe = Join-Path $dir 'appserver.exe'
    if (-not (Test-Path $exe)) { continue }
    $sec = Ler-Ini $f
    $svcNome = Valor $sec 'Service' 'name'
    $sv = if ($svcNome) { $svcs[$svcNome.ToLower()] } else { $null }
    # copia de outra pasta: o servico com esse nome aponta para outro appserver.exe
    if ($sv -and -not (Mesma-Pasta $sv.exe $exe)) { continue }
    $raizRel = $dir.Substring($pasta.TrimEnd('\').Length).TrimStart('\')
    $raiz = Join-Path $pasta (($raizRel -split '\\')[0])
    $id = if ($svcNome) { $svcNome -replace '^TOTVS-Appserver\d*-', '' } else { Split-Path $raiz -Leaf }
    if ($vistos.ContainsKey($id.ToLower())) { continue }
    $vistos[$id.ToLower()] = $true

    $ativo = Valor $sec 'Drivers' 'active'
    $tcp = [int]("0" + $(if ($ativo) { Valor $sec $ativo 'port' } else { '' }))
    $gDb = Secao $sec 'DBAccess'
    $ambs = @(); $dbPorta = 0; $dbServ = ''; $aliases = @()
    foreach ($n in $sec.Keys) {
      $s = $sec[$n]
      if (-not $s.ContainsKey('sourcepath')) { continue }
      $ambs += $n
      $al = if ($s['dbalias']) { $s['dbalias'] } elseif ($gDb -and $gDb['alias']) { $gDb['alias'] } else { '' }
      $po = if ($s['dbport']) { $s['dbport'] } elseif ($gDb -and $gDb['port']) { $gDb['port'] } else { '' }
      $sr = if ($s['dbserver']) { $s['dbserver'] } elseif ($gDb -and $gDb['server']) { $gDb['server'] } else { '' }
      if ($al -and $aliases -notcontains $al) { $aliases += $al }
      if (-not $dbPorta -and $po) { $dbPorta = [int]$po; $dbServ = $sr }
    }
    if (-not $ambs.Count) { continue }

    $local = (-not $dbServ) -or ($dbServ -match '^(localhost|127\.0\.0\.1|\.)$') -or ($dbServ -ieq $env:COMPUTERNAME)
    $dba = $null; $dbManual = "$($cfg.dbaccess[$id])"
    if ($dbManual) {
      $dba = @($dbas | Where-Object { Mesma-Pasta $_.dir $dbManual }) | Select-Object -First 1
      $local = $true
    } elseif ($local -and $dbPorta) {
      $cands = @($dbas | Where-Object { $_.porta -eq $dbPorta })
      $dba = @($cands | Where-Object { $_.dir.ToLower().StartsWith($raiz.ToLower() + '\') }) + $cands | Select-Object -First 1
    }
    $tipos = @(); if ($dba) { foreach ($a in $aliases) { if ($dba.envs[$a.ToLower()]) { $tipos += $dba.envs[$a.ToLower()].tipo } } }
    $tipo = ($tipos | Select-Object -Unique) -join '/'

    $proc = @($procs | Where-Object { Mesma-Pasta $_.ExecutablePath $exe })
    $svRodando = [bool]($sv -and $sv.estado -eq 'Running')
    $modo = if ($svRodando) { 'servico' } elseif ($proc.Count) { 'console' } else { 'parado' }
    $dbModo = if (-not $dba) { '' } elseif ($dba.servicoRodando) { 'servico' } elseif ($dba.pids.Count) { 'console' } else { 'parado' }

    $rel = $cfg.releases[$id]
    if (-not $rel -and ("$id $raiz" -match '(24|25|26)10')) { $rel = $Matches[0] }
    $rpo = $null
    try {
      $r = @(Rpos-Da-Pasta $dir)[0]
      if (Test-Path $r.arquivo) { $i = Get-Item $r.arquivo; $rpo = @{ arquivo = $r.arquivo; data = $i.LastWriteTime.ToString('dd/MM/yyyy HH:mm'); mb = [math]::Round($i.Length / 1MB) } }
    } catch {}

    $lista += [ordered]@{
      id = $id; raiz = $raiz; dir = $dir; ini = $f; servico = $svcNome; servicoExiste = [bool]$sv
      modo = $modo; tcp = $tcp; tcpAberta = (Porta-Aberta $tcp)
      webapp = $(if ($tcp) { "http://localhost:$tcp/webapp/?E=$([uri]::EscapeDataString($ambs[0]))" } else { '' })
      ambientes = $ambs; aliases = $aliases; tipo = $tipo; release = $rel; releaseSalva = [bool]$cfg.releases[$id]
      dbServidor = $dbServ; dbPorta = $dbPorta; dbLocal = $local; dbManual = $dbManual
      dbaccess = $(if ($dba) { [ordered]@{ dir = $dba.dir; porta = $dba.porta; servico = $dba.servico; servicoExiste = $dba.servicoExiste; modo = $dbModo; portaAberta = (Porta-Aberta $dba.porta); data = (Get-Item $dba.exe).LastWriteTime.ToString('dd/MM/yyyy') } } else { $null })
      rpo = $rpo; appData = (Get-Item $exe).LastWriteTime.ToString('dd/MM/yyyy')
    }
  }
  # quem divide o mesmo DBAccess
  foreach ($b in $lista) {
    if (-not $b.dbaccess) { $b.dividido = @(); continue }
    $b.dividido = @($lista | Where-Object { $_.id -ne $b.id -and $_.dbaccess -and (Mesma-Pasta $_.dbaccess.dir $b.dbaccess.dir) } | ForEach-Object { $_.id })
  }
  return @($lista | Sort-Object { $_.id })
}

# ------------------------------------------------------------- subir / desligar
function Garantir-Secao-Servico([string]$ini, [string]$nome) {
  $sec = Ler-Ini $ini
  if (Valor $sec 'Service' 'name') { return (Valor $sec 'Service' 'name') }
  $txt = [IO.File]::ReadAllText($ini, [Text.Encoding]::GetEncoding(1252))
  $txt = $txt.TrimEnd() + "`r`n`r`n[Service]`r`nName=$nome`r`nDisplayName=$nome`r`n"
  [IO.File]::WriteAllText($ini, $txt, [Text.Encoding]::GetEncoding(1252))
  return $nome
}
function Instalar-Servico([string]$exe, [string]$ini, [string]$nomePadrao, [scriptblock]$log) {
  $nome = Garantir-Secao-Servico $ini $nomePadrao
  if (Get-Service $nome -ErrorAction SilentlyContinue) { return $nome }
  & $log "Instalando o servico $nome..."
  $p = Start-Process -FilePath $exe -ArgumentList '-install' -WorkingDirectory (Split-Path $exe) -WindowStyle Hidden -PassThru -Wait
  for ($i = 0; $i -lt 15 -and -not (Get-Service $nome -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
  if (-not (Get-Service $nome -ErrorAction SilentlyContinue)) { throw "Nao foi possivel instalar o servico $nome ($([IO.Path]::GetFileName($exe)) -install, codigo $($p.ExitCode))." }
  & $log "Servico $nome instalado."
  return $nome
}
function Matar-Console([string]$exe, [scriptblock]$log) {
  $ps = @(Get-CimInstance Win32_Process -Filter "Name='$([IO.Path]::GetFileName($exe))'" | Where-Object { Mesma-Pasta $_.ExecutablePath $exe })
  foreach ($p in $ps) {
    # o processo do servico tambem e esse exe: so mata o que nao e servico
    $svc = Get-CimInstance Win32_Service -Filter "ProcessId=$($p.ProcessId)" -ErrorAction SilentlyContinue
    if ($svc) { continue }
    & $log "Fechando o console de $([IO.Path]::GetFileName($exe)) (PID $($p.ProcessId))..."
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  }
  if ($ps.Count) { Start-Sleep 2 }
}
function Abrir-Console([string]$exe, [string]$titulo, [scriptblock]$log) {
  & $log "Abrindo $titulo em console..."
  Start-Process -FilePath $exe -ArgumentList '-console' -WorkingDirectory (Split-Path $exe) -WindowStyle Normal | Out-Null
}

function Parar-Appserver($b, [scriptblock]$log) {
  if ($b.servico -and $b.servicoExiste) { [void](Parar-Servico $b.servico $log) }
  Matar-Console (Join-Path $b.dir 'appserver.exe') $log
}
function Parar-Dbaccess($b, [scriptblock]$log) {
  if (-not $b.dbaccess) { return }
  if ($b.dbaccess.servico -and $b.dbaccess.servicoExiste) { [void](Parar-Servico $b.dbaccess.servico $log) }
  Matar-Console (Join-Path $b.dbaccess.dir 'dbaccess64.exe') $log
}

function Subir-Dbaccess($b, [string]$modo, [scriptblock]$log, $todas = @()) {
  $d = $b.dbaccess
  if (-not $d) {
    if ($b.dbManual) { & $log "AVISO: a pasta do DBAccess indicada ($($b.dbManual)) nao tem dbaccess64.exe e dbaccess.ini; o AppServer vai subir sem DBAccess." }
    elseif ($b.dbLocal) { & $log "AVISO: nao achei o dbaccess.ini com PORT=$($b.dbPorta) na pasta; indique a pasta do DBAccess no card. O AppServer vai subir sem DBAccess." }
    return
  }
  $porta = [int]("0" + (Valor (Ler-Ini (Join-Path $d.dir 'dbaccess.ini')) 'General' 'port'))
  if ($b.dbPorta -and $porta -and $porta -ne $b.dbPorta) { & $log "AVISO: o dbaccess.ini de $($d.dir) usa PORT=$porta, mas o appserver.ini da base procura DBPort=$($b.dbPorta). Confira as portas." }
  if (Porta-Aberta $porta) {
    # no ar em outro modo: troca junto, a menos que outra base ligada dependa dele
    $outros = @($todas | Where-Object { $b.dividido -contains $_.id -and $_.modo -ne 'parado' } | ForEach-Object { $_.id })
    if ($d.modo -eq $modo -or $d.modo -eq 'parado' -or $outros.Count) {
      & $log "DBAccess ja esta no ar (porta $porta$(if ($outros.Count) { ", usado tambem por $($outros -join ', ')" }))."
      return
    }
    & $log "Passando o DBAccess de $($d.modo) para $modo..."
    Parar-Dbaccess $b $log
    Start-Sleep 1
  }
  $exe = Join-Path $d.dir 'dbaccess64.exe'
  if ($modo -eq 'console') { Abrir-Console $exe 'o DBAccess' $log }
  else {
    $nome = Instalar-Servico $exe (Join-Path $d.dir 'dbaccess.ini') "TOTVS-DBAccess-$($b.id)" $log
    Subir-Servico $nome $log
  }
  if (-not (Esperar-Porta $porta 60 $exe 'O DBAccess')) { throw "O DBAccess nao abriu a porta $porta. Veja o dbconsole.log em $($d.dir)." }
  & $log "DBAccess no ar (porta $porta)."
}
# 2610+: a 1a subida cria SYS_COMPANY/_CFG/_CFGIT vazias e o assistente "criar base de teste" (WebApp)
# as preenche. Se o AppServer cai antes do fim do assistente, as tabelas ficam vazias e toda subida
# seguinte morre com "Thread Pool 'MAIN|SD|HTTP' - Slaves must have value". Vazias, podem ser removidas:
# o AppServer as recria e o assistente volta a aparecer.
$script:SYS_COMPANY = @('SYS_COMPANY', 'SYS_COMPANY_CFG', 'SYS_COMPANY_CFGIT')
function Destravar-SysCompany($b, [scriptblock]$log) {
  if (-not $b.dbaccess) { return }
  foreach ($a in $b.aliases) {
    $e = $b.dbaccess.envs[$a.ToLower()]
    if (-not $e -or $e.tipo -notin @('MSSQL', 'POSTGRES')) { continue }
    try {
      $c = Odbc-Conexao $b $a ''
      try {
        $esq = if ($e.tipo -eq 'MSSQL') { 'SCHEMA_NAME()' } else { 'current_schema()' }
        $cmd = $c.CreateCommand()
        $cmd.CommandText = "select TABLE_NAME from INFORMATION_SCHEMA.TABLES where TABLE_SCHEMA = $esq and upper(TABLE_NAME) in ('" + ($script:SYS_COMPANY -join "','") + "')"
        $r = $cmd.ExecuteReader(); $nomes = @()
        try { while ($r.Read()) { $nomes += "$($r.GetValue(0))" } } finally { $r.Close() }
        if (-not ($nomes | Where-Object { $_ -ieq 'SYS_COMPANY' })) { continue }
        $q = if ($e.tipo -eq 'MSSQL') { { param($n) "[$n]" } } else { { param($n) "`"$n`"" } }
        $linhas = 0
        foreach ($n in $nomes) { $linhas += [int]("0" + "$(Odbc-Exec $c "select count(*) from $(& $q $n)")") }
        if ($linhas) { continue }
        & $log "AVISO: no banco do alias $a a SYS_COMPANY existe mas esta vazia (o assistente 'criar base de teste' nao foi concluido). Assim o AppServer 2610 cai ao subir; removendo as tabelas vazias $($nomes -join ', ')..."
        foreach ($n in $nomes) { [void](Odbc-Exec $c "drop table $(& $q $n)") }
        & $log "  Tabelas removidas. Ao abrir o WebApp, conclua o assistente de base de teste."
      } finally { $c.Close() }
    } catch { & $log "AVISO: nao consegui verificar a SYS_COMPANY do alias ${a}: $($_.Exception.Message)" }
  }
}

function Subir-Appserver($b, [string]$modo, [scriptblock]$log) {
  $exe = Join-Path $b.dir 'appserver.exe'
  if (-not (Porta-Aberta $b.tcp)) { Destravar-SysCompany $b $log }
  if ($modo -eq 'console') {
    if ($b.servico -and $b.servicoExiste) { [void](Parar-Servico $b.servico $log) }
    if (Porta-Aberta $b.tcp) { & $log "AppServer ja esta no ar (porta $($b.tcp))."; return }
    Abrir-Console $exe 'o AppServer' $log
  } else {
    Matar-Console $exe $log
    $nome = Instalar-Servico $exe $b.ini "TOTVS-Appserver12-$($b.id)" $log
    Subir-Servico $nome $log
  }
  & $log "Aguardando a porta TCP $($b.tcp)..."
  if (-not (Esperar-Porta $b.tcp 180 $exe 'O AppServer')) { throw "O AppServer nao abriu a porta $($b.tcp). Veja o console.log em $($b.dir)." }
  & $log "AppServer no ar. WebApp: http://localhost:$($b.tcp)/webapp"
}

# Raiz da base + pasta do AppServer e do DBAccess quando estao fora dela (ver Garantir-Permissao)
function Base-Permissoes($b, [scriptblock]$log) {
  $pastas = @($b.raiz)
  foreach ($d in @($b.dir, $(if ($b.dbaccess) { $b.dbaccess.dir }))) {
    if ($d -and -not ($pastas | Where-Object { $_ -and ($d.ToLower() + '\').StartsWith($_.TrimEnd('\').ToLower() + '\') })) { $pastas += $d }
  }
  foreach ($p in $pastas) { Garantir-Permissao $p $log }
}

function Base-Subir($b, [string]$modo, $todas, [scriptblock]$log) {
  & $log "Subindo $($b.id) como $(if ($modo -eq 'console') { 'console' } else { 'servico' })..."
  Base-Permissoes $b $log
  Subir-Dbaccess $b $modo $log $todas
  Subir-Appserver $b $modo $log
}
function Base-Desligar($b, $todas, [scriptblock]$log) {
  & $log "Desligando $($b.id)..."
  Parar-Appserver $b $log
  if ($b.dbaccess) {
    $outros = @($todas | Where-Object { $b.dividido -contains $_.id -and $_.modo -ne 'parado' } | ForEach-Object { $_.id })
    if ($outros.Count) { & $log "DBAccess mantido no ar: tambem e usado por $($outros -join ', ')." }
    else { Parar-Dbaccess $b $log }
  }
  & $log "$($b.id) desligada."
}

# ------------------------------------------------------------- RPO / binarios
# $escolha: '' = RPO da release; 'auto/{pais}/{pasta}' = da pasta da automacao no ARTE
function Base-Rpo($b, [scriptblock]$log, [string]$escolha = '') {
  if (-not $b.release) { throw "Escolha a release da base $($b.id) no card antes de atualizar o RPO." }
  $prep = Rpo-Preparar $b.release $b.dir $log $escolha
  if (-not $prep.pendentes.Count) { & $log "O RPO ja esta na versao do ARTE ($($prep.info.data)). Nada a fazer."; return }
  $modo = $b.modo
  if ($modo -ne 'parado') { Parar-Appserver $b $log; Start-Sleep 2 }
  try { Rpo-Aplicar $prep $log }
  finally { if ($modo -ne 'parado') { Subir-Appserver $b $modo $log } }
}
function Base-Binarios($b, $todas, [scriptblock]$log, [string]$appLocal = '', [string]$versao = '') {
  if (-not $b.release) { throw "Escolha a release da base $($b.id) no card antes de atualizar os binarios." }
  $dirDb = if ($b.dbaccess) { $b.dbaccess.dir } else { $null }
  $pl = Binarios-Planejar $b.release $b.dir $dirDb $log $appLocal $versao
  if (-not $pl.precisaParar) { & $log $(if ($pl.fazWa) { 'Binarios atualizados.' } else { 'Os binarios ja estao na versao do ARTE. Nada a fazer.' }); return }
  $afetadas = @($b)
  if ($pl.fazDb) { $afetadas += @($todas | Where-Object { $b.dividido -contains $_.id }) }
  $voltar = @($afetadas | Where-Object { $_.modo -ne 'parado' })
  $dbModo = if ($b.dbaccess) { $b.dbaccess.modo } else { 'parado' }
  try {
    foreach ($x in $afetadas) { if ($x.modo -ne 'parado') { Parar-Appserver $x $log } }
    if ($pl.fazDb) {
      if ($b.dividido.Count) { & $log "O DBAccess e dividido com $($b.dividido -join ', '): essas bases param e voltam junto." }
      Parar-Dbaccess $b $log
    }
    Start-Sleep 2
    Binarios-Aplicar $pl $log
    Base-Permissoes $b $log
  } finally {
    if ($pl.fazDb -and $dbModo -ne 'parado') { Subir-Dbaccess $b $dbModo $log }
    foreach ($x in $voltar) {
      try { if ($x.dbaccess -and $x.dbaccess.modo -ne 'parado') { Subir-Dbaccess $x $x.dbaccess.modo $log }; Subir-Appserver $x $x.modo $log }
      catch { & $log "AVISO: $($x.id) nao voltou: $($_.Exception.Message)" }
    }
  }
}

# ------------------------------------------------------------- base limpa (SQL Server e Postgres, via ODBC)
function Odbc-Conexao($b, [string]$alias, [string]$banco) {
  $e = $b.dbaccess.envs[$alias.ToLower()]
  if (-not $e) { throw "Alias $alias nao esta no dbaccess.ini." }
  $s = $e.s
  # a senha do dbaccess.ini costuma ser ficticia: tenta tambem login do Windows (SQL Server) e pgpass.conf (Postgres)
  if ($s['connectionstring']) {
    $base = $s['connectionstring']
    $semCred = ($base -replace '(?i)(^|;)\s*(UID|PWD|Trusted_Connection)\s*=[^;]*', '')
    $tent = @($base)
  } else {
    $semCred = "DSN=$alias"
    $tent = @("DSN=$alias;UID=$($s['user']);PWD=$($s['password'])")
  }
  if ($e.tipo -eq 'MSSQL') { $tent += "$semCred;Trusted_Connection=Yes" }
  if ($e.tipo -eq 'POSTGRES') { foreach ($pw in Senhas-Pgpass $s['user']) { $tent += "$semCred;UID=$($s['user']);PWD=$pw" } }
  $erro = ''
  foreach ($cs in $tent) {
    if ($banco) { $cs = ($cs -replace '(?i)(^|;)\s*DATABASE\s*=[^;]*', '') + ";DATABASE=$banco" }
    $c = New-Object Data.Odbc.OdbcConnection ($cs.TrimStart(';'))
    $c.ConnectionTimeout = 15
    try { $c.Open(); return $c } catch { $erro = $_.Exception.InnerException.Message; if (-not $erro) { $erro = $_.Exception.Message }; $c.Dispose() }
  }
  $dica = if ($e.tipo -eq 'MSSQL') { 'nem com a senha do dbaccess.ini nem com o login do Windows' } else { 'nem com a senha do dbaccess.ini nem com o %APPDATA%\postgresql\pgpass.conf' }
  throw "Nao consegui conectar no banco do alias $alias ($dica): $erro"
}
function Senhas-Pgpass([string]$user) {
  $f = Join-Path $env:APPDATA 'postgresql\pgpass.conf'
  if (-not (Test-Path $f)) { return @() }
  $r = @()
  foreach ($l in Get-Content $f) {
    if ($l -match '^\s*#' -or -not $l.Trim()) { continue }
    $p = $l -split '(?<!\\):'
    if ($p.Count -ge 5 -and ($p[3] -eq $user -or $p[3] -eq '*')) { $r += (($p[4..($p.Count - 1)] -join ':') -replace '\\:', ':') }
  }
  return @($r | Select-Object -Unique)
}
function Odbc-Exec($c, [string]$sql) {
  $cmd = $c.CreateCommand(); $cmd.CommandText = $sql; $cmd.CommandTimeout = 0
  # le todos os resultados ate o fim: BACKUP/RESTORE mandam mensagens e fechar antes pode cancelar a operacao
  $r = $cmd.ExecuteReader(); $v = $null
  try { do { while ($r.Read()) { if ($null -eq $v -and $r.FieldCount) { $v = $r.GetValue(0) } } } while ($r.NextResult()) }
  finally { $r.Close() }
  return $v
}
function Bancos-Da-Base($b) {
  if (-not $b.dbaccess) { throw "A base $($b.id) nao tem DBAccess local encontrado." }
  $res = @()
  foreach ($a in $b.aliases) {
    $e = $b.dbaccess.envs[$a.ToLower()]
    if (-not $e) { continue }
    if ($e.tipo -notin @('MSSQL', 'POSTGRES')) { throw "Base limpa so existe para SQL Server e Postgres (alias $a e $($e.tipo))." }
    $c = Odbc-Conexao $b $a ''
    try { $nome = "$(Odbc-Exec $c $(if ($e.tipo -eq 'MSSQL') { 'select DB_NAME()' } else { 'select current_database()' }))" } finally { $c.Close() }
    if ($nome -in @('master', 'model', 'msdb', 'tempdb', 'postgres', 'template0', 'template1') -or -not $nome) { throw "O alias $a caiu no banco de sistema '$nome'. Confira o dbaccess.ini / DSN." }
    if ($res.nome -notcontains $nome) { $res += @{ alias = $a; tipo = $e.tipo; nome = $nome } }
  }
  if (-not $res.Count) { throw 'Nenhum banco encontrado para a base.' }
  return $res
}
function Base-Limpa($b, [string]$acao, $todas, [scriptblock]$log) {
  $dbs = Bancos-Da-Base $b
  $modo = $b.modo
  if ($acao -eq 'restaurar' -and $modo -ne 'parado') { Parar-Appserver $b $log }
  try {
    foreach ($d in $dbs) {
      $sistema = if ($d.tipo -eq 'MSSQL') { 'master' } else { 'postgres' }
      $c = Odbc-Conexao $b $d.alias $sistema
      try {
        $n = $d.nome
        if ($d.tipo -eq 'MSSQL') {
          $dir = "$(Odbc-Exec $c "select cast(SERVERPROPERTY('InstanceDefaultBackupPath') as nvarchar(400))")".TrimEnd('\')
          $bak = "$dir\${n}_LIMPA.bak"
          if ($acao -eq 'gravar') {
            & $log "Gravando a base limpa de $n em $bak..."
            try { [void](Odbc-Exec $c "BACKUP DATABASE [$n] TO DISK = N'$bak' WITH INIT, FORMAT, COPY_ONLY, COMPRESSION") }
            catch { & $log '  (sem compressao: esta edicao do SQL Server nao comprime backup)'; [void](Odbc-Exec $c "BACKUP DATABASE [$n] TO DISK = N'$bak' WITH INIT, FORMAT, COPY_ONLY") }
          } else {
            if (-not "$(Odbc-Exec $c "declare @r table(a int,b int,c int); insert @r exec master.dbo.xp_fileexist N'$bak'; select a from @r")".StartsWith('1')) { throw "Base limpa $bak nao existe. Grave a base limpa antes." }
            & $log "Restaurando $n a partir de $bak..."
            try { [void](Odbc-Exec $c "IF DB_ID(N'$n') IS NOT NULL ALTER DATABASE [$n] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [$n] FROM DISK = N'$bak' WITH REPLACE") }
            finally { try { [void](Odbc-Exec $c "IF DB_ID(N'$n') IS NOT NULL ALTER DATABASE [$n] SET MULTI_USER") } catch {} }
          }
        } else {
          if ($acao -eq 'gravar') {
            & $log "Gravando $n como ${n}_LIMPA..."
            [void](Odbc-Exec $c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = '$n' and pid <> pg_backend_pid()")
            [void](Odbc-Exec $c "DROP DATABASE IF EXISTS `"${n}_LIMPA_NOVO`"")
            [void](Odbc-Exec $c "CREATE DATABASE `"${n}_LIMPA_NOVO`" TEMPLATE `"$n`"")
            [void](Odbc-Exec $c "DROP DATABASE IF EXISTS `"${n}_LIMPA`"")
            [void](Odbc-Exec $c "ALTER DATABASE `"${n}_LIMPA_NOVO`" RENAME TO `"${n}_LIMPA`"")
            [void](Odbc-Exec $c "ALTER DATABASE `"${n}_LIMPA`" WITH ALLOW_CONNECTIONS false")
          } else {
            if (-not "$(Odbc-Exec $c "select count(*) from pg_database where datname = '${n}_LIMPA'")".StartsWith('1')) { throw "${n}_LIMPA nao existe. Grave a base limpa antes." }
            & $log "Restaurando $n a partir de ${n}_LIMPA..."
            [void](Odbc-Exec $c "DROP DATABASE IF EXISTS `"$n`" WITH (FORCE)")
            [void](Odbc-Exec $c "CREATE DATABASE `"$n`" TEMPLATE `"${n}_LIMPA`"")
          }
        }
      } finally { $c.Close() }
    }
    & $log $(if ($acao -eq 'gravar') { 'Base limpa gravada.' } else { 'Base restaurada.' })
  } finally {
    if ($acao -eq 'restaurar' -and $modo -ne 'parado') { Subir-Appserver $b $modo $log }
  }
}

# ------------------------------------------------------------- despacho (roda no runspace do job)
function Executar-Acao-Base([string]$id, [string]$acao, [scriptblock]$log, [string]$appLocal = '', [string]$versao = '') {
  $cfg = Bases-Config
  $todas = Descobrir-Bases $cfg.pasta
  $b = $todas | Where-Object { $_.id -eq $id } | Select-Object -First 1
  if (-not $b) { throw "Base $id nao encontrada em $($cfg.pasta)." }
  # Descobrir-Bases devolve o DBAccess resumido; aqui precisa dos envs do dbaccess.ini
  if ($b.dbaccess) {
    $sec = Ler-Ini (Join-Path $b.dbaccess.dir 'dbaccess.ini'); $envs = @{}
    foreach ($n in $sec.Keys) { if ($n -match '^([^/]+)/(.+)$') { $envs[$Matches[2].ToLower()] = @{ tipo = $Matches[1].ToUpper(); alias = $Matches[2]; s = $sec[$n] } } }
    $b.dbaccess.envs = $envs
  }
  switch ($acao) {
    'subir-servico' { Base-Subir $b 'servico' $todas $log }
    'subir-console' { Base-Subir $b 'console' $todas $log }
    'desligar' { Base-Desligar $b $todas $log }
    'rpo' { Base-Rpo $b $log $versao }
    'binarios' { Base-Binarios $b $todas $log $appLocal $versao }
    'gravar-limpa' { Base-Limpa $b 'gravar' $todas $log }
    'restaurar-limpa' { Base-Limpa $b 'restaurar' $todas $log }
    'ini-rest' { Base-Ini-Rest $b $log }
    'backup' { Base-Backup $b $log }
    'reiniciar' { Base-Reiniciar $b $todas $log }
    default { throw "Acao invalida: $acao" }
  }
}

# ------------------------------------------------------------- INI: REST no formato da Base_Congelada
# Le o appserver.ini como linhas: devolve lista de @{ nome; linhas } (a 1a sem nome = cabecalho)
function Ini-Blocos([string[]]$linhas) {
  $blocos = New-Object Collections.ArrayList
  $atual = @{ nome = ''; linhas = New-Object Collections.ArrayList }; [void]$blocos.Add($atual)
  foreach ($l in $linhas) {
    if ($l.Trim() -match '^\[(.+)\]$') { $atual = @{ nome = $Matches[1].Trim(); linhas = New-Object Collections.ArrayList }; [void]$blocos.Add($atual) }
    [void]$atual.linhas.Add($l)
  }
  return $blocos
}
function Bloco-Chaves($bl) {
  $h = [ordered]@{}
  foreach ($l in $bl.linhas) { if ($l.Trim() -match '^([^;\[=][^=]*?)\s*=\s*(.*)$') { $h[$Matches[1].Trim()] = $Matches[2].Trim() } }
  return $h
}
function Chave([System.Collections.IDictionary]$h, [string]$k) { foreach ($n in $h.Keys) { if ($n -ieq $k) { return $h[$n] } }; return '' }

# Refaz [OnStart]/[httpjob]/[HTTPV11]/sockets/URIs; 2610+: LocalFiles=SQLITE nos ambientes
function Base-Ini-Rest($b, [scriptblock]$log) {
  $ansi = [Text.Encoding]::GetEncoding(1252)
  $ini = $b.ini
  $blocos = Ini-Blocos ([IO.File]::ReadAllLines($ini, $ansi))
  $porNome = @{}; foreach ($x in $blocos) { if ($x.nome) { $porNome[$x.nome.ToLower()] = $x } }
  $ambs = @($b.ambientes)

  # REST atual: porta e chaves extras da URI de cada ambiente
  $rest = @{}; $tirar = @{ 'onstart' = 1; 'httpjob' = 1; 'httpv11' = 1 }
  $h11 = $porNome['httpv11']
  $jobsAtuais = @()
  if ($porNome['onstart']) { $j = Chave (Bloco-Chaves $porNome['onstart']) 'jobs'; if ($j) { $jobsAtuais = @($j -split '\s*,\s*' | Where-Object { $_ }) } }
  if ($h11) {
    foreach ($s in ((Chave (Bloco-Chaves $h11) 'sockets') -split '\s*,\s*' | Where-Object { $_ })) {
      $bs = $porNome[$s.ToLower()]; if (-not $bs) { continue }
      $tirar[$s.ToLower()] = 1
      $ks = Bloco-Chaves $bs
      foreach ($u in ((Chave $ks 'uris') -split '\s*,\s*' | Where-Object { $_ })) {
        $bu = $porNome[$u.ToLower()]; if (-not $bu) { continue }
        $tirar[$u.ToLower()] = 1
        $ku = Bloco-Chaves $bu
        $env = Chave $ku 'environment'; if (-not $env) { $env = $ambs[0] }
        if (-not $rest.ContainsKey($env.ToLower())) { $rest[$env.ToLower()] = @{ porta = [int]("0" + (Chave $ks 'port')); extra = $ku } }
      }
    }
  }
  # porta livre para ambiente sem REST
  $usadas = Get-PortasDeclaradas (Split-Path $b.raiz); foreach ($k in (Get-PortasEmUso).Keys) { $usadas[$k] = 1 }
  # WebMonitor: ligado e com porta, como nas bases 2610 que sobem
  $wm = $porNome['webmonitor']; $wmPorta = 0
  if ($wm) { $wmPorta = [int]("0" + (Chave (Bloco-Chaves $wm) 'port')) }
  if (-not $wmPorta) { $wmPorta = 28250; while ($usadas.ContainsKey($wmPorta)) { $wmPorta++ } }
  $usadas[$wmPorta] = 1
  $tirar['webmonitor'] = 1
  foreach ($r in $rest.Values) { $usadas[$r.porta] = 1 }
  $p = 8090
  foreach ($a in $ambs) {
    if ($rest.ContainsKey($a.ToLower()) -and $rest[$a.ToLower()].porta) { continue }
    while ($usadas.ContainsKey($p)) { $p++ }
    $rest[$a.ToLower()] = @{ porta = $p; extra = [ordered]@{} }; $usadas[$p] = 1
    & $log "AVISO: $a nao tinha REST; vai usar a porta $p."
  }

  # secoes soltas com os nomes novos tambem saem (senao ficariam duplicadas)
  $i = 0; foreach ($a in $ambs) { $suf = if ($i) { "_$a" } else { '' }; $tirar["httprest$suf".ToLower()] = 1; $tirar["httpuri$suf".ToLower()] = 1; $i++ }
  # monta o arquivo novo: tudo menos as secoes de REST antigas (o [Service] vai para o fim)
  $saida = New-Object Collections.ArrayList
  $servico = $null
  $sqlite = ([int]("0" + $b.release)) -ge 2610
  $ambsL = @($ambs | ForEach-Object { $_.ToLower() })
  foreach ($x in $blocos) {
    $n = $x.nome.ToLower()
    if ($n -and $tirar.ContainsKey($n)) { continue }
    if ($n -eq 'service') { $servico = $x; continue }
    $ls = @($x.linhas)
    if ($sqlite -and $ambsL -contains $n) {
      $tem = $false
      $ls = @($ls | ForEach-Object {
          if ($_.Trim() -match '^localfiles\s*=') { $tem = $true; 'LocalFiles=SQLITE' } else { $_ } })
      if (-not $tem) { $ls = @($ls[0], 'LocalFiles=SQLITE') + @($ls | Select-Object -Skip 1) }
    }
    while ($ls.Count -gt 1 -and -not $ls[$ls.Count - 1].Trim()) { $ls = @($ls | Select-Object -First ($ls.Count - 1)) }
    foreach ($l in $ls) { [void]$saida.Add($l) }
    if ($x.nome -or $ls.Count) { [void]$saida.Add('') }
  }
  $jobs = @($jobsAtuais | Where-Object { $_ -ine 'httpjob' }); $jobs = @('httpjob') + $jobs
  $padrao = @('url', 'preparein', 'instances', 'stateless', 'corsenable', 'environment', 'alloworigin')
  [void]$saida.Add('[WEBMONITOR]'); [void]$saida.Add('ENABLE=1'); [void]$saida.Add("Port=$wmPorta"); [void]$saida.Add('')
  & $log "WebMonitor ligado na porta $wmPorta"
  [void]$saida.Add('[OnStart]'); [void]$saida.Add("jobs=$($jobs -join ',')"); [void]$saida.Add('RefreshRate=30'); [void]$saida.Add('')
  [void]$saida.Add('[httpjob]'); [void]$saida.Add('main=http_start'); [void]$saida.Add("environment=$($ambs[0])"); [void]$saida.Add('')
  $nomes = @(); $i = 0
  foreach ($a in $ambs) { $suf = if ($i) { "_$a" } else { '' }; $nomes += , @($a, "HTTPREST$suf", "HTTPURI$suf"); $i++ }
  [void]$saida.Add('[HTTPV11]'); [void]$saida.Add('Enable=1'); [void]$saida.Add('Sockets=' + (($nomes | ForEach-Object { $_[1] }) -join ',')); [void]$saida.Add('')
  foreach ($n in $nomes) {
    $r = $rest[$n[0].ToLower()]
    foreach ($l in @("[$($n[1])]", "Port=$($r.porta)", "URIs=$($n[2])", 'Security=1', 'IPsBind=', '',
        "[$($n[2])]", 'URL=/rest', 'PrepareIn=all', 'Instances=1,1', 'Stateless=1', 'CORSEnable=1', "Environment=$($n[0])")) { [void]$saida.Add($l) }
    foreach ($k in $r.extra.Keys) { if ($padrao -notcontains $k.ToLower()) { [void]$saida.Add("$k=$($r.extra[$k])") } }
    [void]$saida.Add('AllowOrigin=*'); [void]$saida.Add('')
    & $log "REST de $($n[0]): porta $($r.porta), http://localhost:$($r.porta)/rest"
  }
  if ($servico) { foreach ($l in $servico.linhas) { [void]$saida.Add($l) } }

  $bak = "$ini.bak_rest_$(Get-Date -Format yyyyMMdd_HHmmss)"
  Copy-Item -LiteralPath $ini $bak -Force
  & $log "Copia do INI atual: $bak"
  $modo = $b.modo
  if ($modo -ne 'parado') { Parar-Appserver $b $log; Start-Sleep 2 }
  try {
    [IO.File]::WriteAllText($ini, (($saida -join "`r`n").TrimEnd() + "`r`n"), $ansi)
    & $log "appserver.ini atualizado$(if ($sqlite) { ' (REST no formato da Base_Congelada e LocalFiles=SQLITE)' } else { ' (REST no formato da Base_Congelada)' })."
  } finally { if ($modo -ne 'parado') { Subir-Appserver $b $modo $log } }
}

# ------------------------------------------------------------- backup do momento (base continua no ar)
# MSSQL: BACKUP COPY_ONLY na pasta padrao de backup da instancia. POSTGRES: pg_dump -Fc em <base>\backups.
function Base-Backup($b, [scriptblock]$log) {
  $dbs = Bancos-Da-Base $b
  $quando = Get-Date -Format 'yyyyMMdd_HHmm'
  $feitos = @()
  foreach ($d in $dbs) {
    $n = $d.nome
    $sistema = if ($d.tipo -eq 'MSSQL') { 'master' } else { 'postgres' }
    if ($d.tipo -eq 'MSSQL') {
      $c = Odbc-Conexao $b $d.alias $sistema
      try {
        $dir = "$(Odbc-Exec $c "select cast(SERVERPROPERTY('InstanceDefaultBackupPath') as nvarchar(400))")".TrimEnd('\')
        $bak = "$dir\${n}_$quando.bak"
        & $log "Backup de $n em $bak (a base continua no ar)..."
        try { [void](Odbc-Exec $c "BACKUP DATABASE [$n] TO DISK = N'$bak' WITH INIT, FORMAT, COPY_ONLY, COMPRESSION") }
        catch { & $log '  (sem compressao: esta edicao do SQL Server nao comprime backup)'; [void](Odbc-Exec $c "BACKUP DATABASE [$n] TO DISK = N'$bak' WITH INIT, FORMAT, COPY_ONLY") }
        $feitos += $bak
      } finally { $c.Close() }
    } else {
      $c = Odbc-Conexao $b $d.alias $n
      try {
        $porta = "$(Odbc-Exec $c 'select inet_server_port()')".Trim(); if (-not $porta) { $porta = '5432' }
        $user = "$(Odbc-Exec $c 'select current_user')".Trim()
      } finally { $c.Close() }
      $pg = Find-PgBin
      if (-not $pg) { throw 'pg_dump nao encontrado (PostgreSQL nao esta em Program Files).' }
      $dir = Join-Path $b.raiz 'backups'; New-Item -ItemType Directory -Force -Path $dir | Out-Null
      $arq = Join-Path $dir "${n}_$quando.backup"
      & $log "Backup de $n em $arq (pg_dump, a base continua no ar)..."
      $ini = "$($b.dbaccess.envs[$d.alias.ToLower()].s['password'])"
      $ok = $false; $saida = ''
      # 1o sem senha (pg_dump usa o pgpass.conf sozinho), depois com a senha do dbaccess.ini
      foreach ($pw in @($null, $ini) | Select-Object -Unique) {
        if ($pw) { $env:PGPASSWORD = $pw } else { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
        $r = Invoke-Exe (Join-Path $pg 'pg_dump.exe') ("-h localhost -p $porta -U " + (Q $user) + ' -w -Fc -f ' + (Q $arq) + ' ' + (Q $n))
        if ($r.codigo -eq 0) { $ok = $true; break }
        $saida = $r.saida
      }
      Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
      if (-not $ok) { Remove-Item $arq -Force -ErrorAction SilentlyContinue; throw "pg_dump falhou: $saida" }
      $feitos += $arq
    }
  }
  foreach ($f in $feitos) { & $log "Backup pronto: $f" }
}

# ------------------------------------------------------------- reiniciar (depois de editar um INI)
function Base-Reiniciar($b, $todas, [scriptblock]$log) {
  $modo = $b.modo
  if ($modo -eq 'parado') { & $log "$($b.id) esta parada: nada a reiniciar."; return }
  Base-Desligar $b $todas $log
  Start-Sleep 2
  Base-Subir $b $modo $todas $log
}

# ------------------------------------------------------------- editor de INI (livre, com .bak a cada gravacao)
function Base-PorId([string]$id) {
  $b = Descobrir-Bases (Bases-Config).pasta | Where-Object { $_.id -eq $id } | Select-Object -First 1
  if (-not $b) { throw "Base $id nao encontrada." }
  return $b
}
# so os INIs da propria base: o appserver.ini dela e o dbaccess.ini do DBAccess ligado a ela
function Ini-Arquivo($b, [string]$qual) {
  switch ($qual) {
    'appserver' { return [string]$b.ini }
    'dbaccess' { if (-not $b.dbaccess) { throw "A base $($b.id) nao tem um DBAccess local ligado a ela." }; return (Join-Path $b.dbaccess.dir 'dbaccess.ini') }
    default { throw "INI invalido: $qual" }
  }
}
function Hash-Bytes([byte[]]$by) {
  $h = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($h.ComputeHash($by)) -replace '-', '') } finally { $h.Dispose() }
}
# le o arquivo guardando a codificacao (utf8bom / utf8 / ansi) e o fim de linha, para gravar igual
function Ini-LerTexto([string]$arq) {
  $by = [IO.File]::ReadAllBytes($arq)
  if ($by.Length -ge 3 -and $by[0] -eq 0xEF -and $by[1] -eq 0xBB -and $by[2] -eq 0xBF) { $cod = 'utf8bom'; $txt = [Text.Encoding]::UTF8.GetString($by, 3, $by.Length - 3) }
  else {
    try { $txt = (New-Object Text.UTF8Encoding($false, $true)).GetString($by); $cod = $(if ($by | Where-Object { $_ -gt 127 } | Select-Object -First 1) { 'utf8' } else { 'ansi' }) }
    catch { $cod = 'ansi'; $txt = [Text.Encoding]::Default.GetString($by) }
  }
  return @{ texto = $txt; codificacao = $cod; eol = $(if ($txt.Contains("`r`n")) { 'crlf' } else { 'lf' }); hash = (Hash-Bytes $by) }
}
function Ini-Backups([string]$arq) {
  $nome = Split-Path $arq -Leaf
  return @(Get-ChildItem -LiteralPath (Split-Path $arq) -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -ne $nome -and $_.Name -like "$nome*" -and $_.Name -match '(?i)bak' } |
      Sort-Object LastWriteTime -Descending | Select-Object -First 30 |
      ForEach-Object { @{ nome = $_.Name; data = $_.LastWriteTime.ToString('dd/MM/yyyy HH:mm:ss'); bytes = $_.Length } })
}
function Ini-Ler([string]$id, [string]$qual) {
  $b = Base-PorId $id; $arq = Ini-Arquivo $b $qual
  if (-not (Test-Path -LiteralPath $arq)) { throw "Arquivo nao encontrado: $arq" }
  $r = Ini-LerTexto $arq
  $r.caminho = $arq; $r.backups = @(Ini-Backups $arq); $r.temDbaccess = [bool]$b.dbaccess; $r.modo = $b.modo
  return $r
}
function Ini-LerBackup([string]$id, [string]$qual, [string]$nome) {
  $b = Base-PorId $id; $arq = Ini-Arquivo $b $qual
  if ($nome -notmatch '^[^\\/:*?"<>|]+$' -or -not $nome.StartsWith((Split-Path $arq -Leaf), [StringComparison]::OrdinalIgnoreCase)) { throw "Backup invalido: $nome" }
  $f = Join-Path (Split-Path $arq) $nome
  if (-not (Test-Path -LiteralPath $f)) { throw "Backup nao encontrado: $nome" }
  return (Ini-LerTexto $f)
}
# $hash = o do arquivo quando foi aberto no editor: se mudou no disco, nao sobrescreve
function Ini-Gravar([string]$id, [string]$qual, [string]$texto, [string]$hash) {
  $b = Base-PorId $id; $arq = Ini-Arquivo $b $qual
  $atual = Ini-LerTexto $arq
  if ($hash -and $hash -ne $atual.hash) { throw 'O arquivo mudou no disco desde que foi aberto no editor. Recarregue e refaca a alteracao.' }
  $t = $texto -replace "`r`n", "`n"
  if ($atual.eol -eq 'crlf') { $t = $t -replace "`n", "`r`n" }
  $enc = switch ($atual.codificacao) { 'utf8bom' { New-Object Text.UTF8Encoding($true) } 'utf8' { New-Object Text.UTF8Encoding($false) } default { [Text.Encoding]::Default } }
  $bak = "$arq.bak_editor_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
  Copy-Item -LiteralPath $arq $bak -Force
  [IO.File]::WriteAllText($arq, $t, $enc)
  $novo = Ini-LerTexto $arq
  return @{ ok = $true; hash = $novo.hash; backup = (Split-Path $bak -Leaf); backups = @(Ini-Backups $arq); modo = $b.modo }
}

# ------------------------------------------------------------- web-agent: versoes instaladas e launch
# versao: registro de desinstalacao (MSI grava APPLICATIONROOTDIRECTORY) > nome da pasta (web-agent-1.1.1) > '?'
function WebAgent-VersoesRegistro {
  $m = @{}
  foreach ($k in 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall') {
    foreach ($x in @(Get-ChildItem $k -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue })) {
      if ("$($x.DisplayName)" -notmatch '(?i)web.?agent') { continue }
      $dir = "$($x.InstallLocation)"
      if (-not $dir -and "$($x.UninstallString)" -match 'APPLICATIONROOTDIRECTORY=(.+?)\\?\s*$') { $dir = $Matches[1] }
      if ($dir -and $x.DisplayVersion) { $m[$dir.TrimEnd('\').ToLower()] = ("$($x.DisplayVersion)" -replace '^(\d+\.\d+\.\d+)\.0$', '$1') }
    }
  }
  return $m
}
function WebAgent-Lista {
  $reg = WebAgent-VersoesRegistro
  $exes = New-Object Collections.ArrayList
  foreach ($raiz in @((Join-Path $env:LOCALAPPDATA 'Programs'), $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
    if (-not $raiz -or -not (Test-Path -LiteralPath $raiz)) { continue }
    foreach ($d in @(Get-ChildItem -LiteralPath $raiz -Directory -Filter 'web-agent*' -ErrorAction SilentlyContinue)) {
      $e = Join-Path $d.FullName 'web-agent.exe'; if (Test-Path -LiteralPath $e) { [void]$exes.Add(@{ exe = $e; manual = $false }) }
    }
  }
  foreach ($e in @((Bases-Config).webagents)) { if ($e -and (Test-Path -LiteralPath $e) -and -not ($exes | Where-Object { $_.exe -ieq $e })) { [void]$exes.Add(@{ exe = $e; manual = $true }) } }
  $rodando = @(Get-Process web-agent -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Path)".ToLower() })
  return @($exes | ForEach-Object {
      $dir = (Split-Path $_.exe).TrimEnd('\')
      $v = $reg[$dir.ToLower()]
      if (-not $v -and (Split-Path $dir -Leaf) -match '(\d+\.\d+\.\d+(?:[-_.]?(?:rc|RC)\d+)?)') { $v = $Matches[1] }
      @{ exe = $_.exe; pasta = $dir; versao = $(if ($v) { $v } else { '?' }); manual = $_.manual; rodando = ($rodando -contains $_.exe.ToLower()); data = (Get-Item -LiteralPath $_.exe).LastWriteTime.ToString('dd/MM/yyyy') }
    } | Sort-Object { $_.versao } -Descending)
}
function WebAgent-Adicionar([string]$exe) {
  if (-not $exe -or (Split-Path $exe -Leaf) -ne 'web-agent.exe' -or -not (Test-Path -LiteralPath $exe)) { throw 'Escolha um arquivo web-agent.exe.' }
  $c = Bases-Config
  if (-not ($c.webagents | Where-Object { $_ -ieq $exe })) { $c.webagents = @($c.webagents) + $exe; Bases-Salvar $c }
}
function WebAgent-Remover([string]$exe) { $c = Bases-Config; $c.webagents = @($c.webagents | Where-Object { $_ -ine $exe }); Bases-Salvar $c }
function Navegadores {
  $l = @(
    @{ nome = 'Microsoft Edge'; exe = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" },
    @{ nome = 'Microsoft Edge'; exe = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" },
    @{ nome = 'Google Chrome'; exe = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" },
    @{ nome = 'Google Chrome'; exe = "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe" },
    @{ nome = 'Google Chrome'; exe = "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe" },
    @{ nome = 'Mozilla Firefox'; exe = "$env:ProgramFiles\Mozilla Firefox\firefox.exe" })
  $vistos = @{}
  return @($l | Where-Object { (Test-Path -LiteralPath $_.exe) -and -not $vistos[$_.nome] } | ForEach-Object { $vistos[$_.nome] = $true; $_ })
}
# web-agent.exe launch "URL" [--browser="navegador"]. O app roda elevado: o launch vai por um .cmd aberto
# pelo explorer.exe, que roda como o usuario comum (navegador elevado da problema e avisos)
function WebAgent-Abrir([string]$exe, [string]$url, [string]$browser) {
  $ok = @(WebAgent-Lista | Where-Object { $_.exe -ieq $exe })
  if (-not $ok.Count) { throw "web-agent nao cadastrado: $exe" }
  if ($url -notmatch '^http://localhost:\d{2,5}/webapp/(\?[A-Za-z0-9_=&%.\-]*)?$') { throw "URL invalida: $url" }
  if ($browser -and (-not (Test-Path -LiteralPath $browser) -or $browser -notmatch '(?i)\.exe$')) { throw "Navegador nao encontrado: $browser" }
  $linha = '@start "" "' + $exe + '" launch "' + ($url -replace '%', '%%') + '"'
  if ($browser) { $linha += ' --browser="' + $browser + '"' }
  $dir = Join-Path $env:TEMP 'CriadorAmbientes'; New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $cmd = Join-Path $dir 'webagent-launch.cmd'
  [IO.File]::WriteAllText($cmd, "$linha`r`n", [Text.Encoding]::Default)
  Start-Process explorer.exe -ArgumentList ('"' + $cmd + '"')
  return @{ ok = $true; comando = ($linha -replace '^@start "" ', '') }
}
