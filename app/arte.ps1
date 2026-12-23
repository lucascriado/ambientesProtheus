# =====================================================================
#  ARTE (arte.engpro.totvs.com.br) - listagem, download com cache e troca de RPO
#  Compativel com Windows PowerShell 5.1. Pode ser:
#   - carregado (dot-source) pelo motor.ps1 do Criador de Ambientes;
#   - executado direto (Protheus_Bases.bat / Painel de Bases):
#       arte.ps1 -Acao trocar-rpo -Release 2510 -Servico TOTVS-Appserver12-R2510
#       arte.ps1 -Acao trocar-binarios -Release 2510 -Servico TOTVS-Appserver12-R2510 -ServicoDb TOTVS-DBAccess-R2510 [-Outros "svc1 svc2"]
#       arte.ps1 -Acao info -Release 2510
#       arte.ps1 -Acao login
# =====================================================================
param([string]$Acao = '', [string]$Release = '', [string]$Servico = '', [string]$ServicoDb = '', [string]$Outros = '')

$script:ARTE_URL = 'https://arte.engpro.totvs.com.br/'
$script:ARTE_APP = $PSScriptRoot
$script:ARTE_CRED = Join-Path $env:APPDATA 'CriadorAmbientes\arte.cred.xml'
$script:ARTE_CACHE = Join-Path $env:LOCALAPPDATA 'CriadorAmbientes\cache'
$script:ARTE_ITENS = @('appserver', 'dbaccess', 'webapp', 'webagent', 'rpo', 'dicionario', 'help', 'menus')

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Arte-TemLogin { return (Test-Path $script:ARTE_CRED) }

function Arte-Auth {
  if (-not (Test-Path $script:ARTE_CRED)) { throw 'Login do ARTE nao configurado. Use o botao "Login do ARTE" (ou rode arte-login.ps1).' }
  $c = Import-Clixml $script:ARTE_CRED
  $par = $c.UserName + ':' + $c.GetNetworkCredential().Password
  return 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($par))
}

function Arte-Request([string]$caminho, [string]$accept = '') {
  $req = [Net.HttpWebRequest]::Create($script:ARTE_URL + $caminho.TrimStart('/'))
  $req.Headers['Authorization'] = (Arte-Auth)
  if ($accept) { $req.Accept = $accept }
  $req.Timeout = 30000
  $req.ReadWriteTimeout = 120000
  $req.UserAgent = 'CriadorAmbientes'
  try { return $req.GetResponse() }
  catch [Net.WebException] {
    $r = $_.Exception.Response
    if ($r -and [int]$r.StatusCode -eq 401) { throw 'O ARTE recusou o login (401). Refaca o "Login do ARTE".' }
    if ($r -and [int]$r.StatusCode -eq 404) { throw "Nao existe no ARTE: $caminho" }
    throw "Falha ao acessar o ARTE ($caminho): $($_.Exception.Message)"
  }
}

function Arte-Listar([string]$pasta) {
  if (-not $pasta.EndsWith('/')) { $pasta += '/' }
  $resp = Arte-Request $pasta 'application/json'
  try {
    $sr = New-Object IO.StreamReader ($resp.GetResponseStream(), [Text.Encoding]::UTF8)
    $txt = $sr.ReadToEnd(); $sr.Close()
  } finally { $resp.Close() }
  # no PS 5.1 o ConvertFrom-Json devolve o array inteiro como um objeto so: desenrola aqui
  $j = $txt | ConvertFrom-Json
  foreach ($x in $j) { $x }
}

# Resolve "pasta/arquivo" (aceita * no nome e {a,b} no caminho: fica com o arquivo mais recente entre as opcoes)
function Arte-Resolver([string]$caminho) {
  if ($caminho -match '^(.*)\{([^}]+)\}(.*)$') {
    $ini = $Matches[1]; $fim = $Matches[3]; $melhor = $null; $erro = $null
    foreach ($op in $Matches[2].Split(',')) {
      try {
        $x = Arte-Resolver ($ini + $op.Trim() + $fim)
        if (-not $melhor -or [datetime]$x.data -gt [datetime]$melhor.data) { $melhor = $x }
      } catch { $erro = $_.Exception.Message }
    }
    if (-not $melhor) { throw $erro }
    return $melhor
  }
  return (Arte-Resolver1 $caminho)
}

# Resolve um caminho simples -> caminho, nome, tamanho, data e versao (irmao de mesmo tamanho)
function Arte-Resolver1([string]$caminho) {
  $i = $caminho.LastIndexOf('/')
  $pasta = $caminho.Substring(0, $i + 1); $padrao = $caminho.Substring($i + 1)
  $lista = @(Arte-Listar $pasta | Where-Object { -not $_.is_dir -and -not "$($_.name)".EndsWith('/') })
  $f = $lista | Where-Object { $_.name -like $padrao } | Sort-Object { $_.name.Length } | Select-Object -First 1
  if (-not $f) { throw "Arquivo '$padrao' nao encontrado em $pasta" }
  $irmao = $lista | Where-Object { $_.name -ne $f.name -and [int64]$_.size -eq [int64]$f.size -and $_.name -notmatch '^\d\d-\d\d-\d\d-' } | Select-Object -First 1
  if (-not $irmao) { $irmao = $lista | Where-Object { $_.name -ne $f.name -and [int64]$_.size -eq [int64]$f.size } | Select-Object -First 1 }
  if (-not $irmao -and $f.name -notmatch '\d+\.\d+\.\d+') {
    $irmao = $lista | Where-Object { $_.name -ne $f.name -and $_.name -match '\d+\.\d+\.\d+' -and $_.name -notmatch '-dbg|relwithdbg' } |
      Sort-Object { [datetime]$_.mod_time } -Descending | Select-Object -First 1
  }
  return @{
    caminho = $pasta + $f.name; nome = $f.name; tamanho = [int64]$f.size
    data = ([datetime]$f.mod_time).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    versao = $(if ($f.name -match '\d+\.\d+\.\d+') { $f.name } elseif ($irmao) { $irmao.name } else { '' })
  }
}

function Arte-Config {
  $j = Get-Content (Join-Path $script:ARTE_APP 'arte-releases.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  return $j
}
function Arte-Releases { return @((Arte-Config).releases.PSObject.Properties | ForEach-Object { $_.Name } | Sort-Object) }

function Arte-Caminhos([string]$release) {
  $cfg = Arte-Config
  $r = $cfg.releases.$release
  if (-not $r) { throw "Release '$release' nao cadastrada em arte-releases.json." }
  $m = @{}
  foreach ($k in $script:ARTE_ITENS) {
    $v = $r.$k; if (-not $v) { $v = $cfg.comum.$k }
    if ($v) { $m[$k] = "$v" }
  }
  return $m
}

# Situacao de cada peca da release no ARTE e no cache (para a tela)
# $trocas: item -> caminho no ARTE, no lugar do caminho da release
function Arte-Info([string]$release, [string[]]$itens = $script:ARTE_ITENS, [hashtable]$trocas = @{}) {
  $cam = Arte-Caminhos $release
  foreach ($k in $trocas.Keys) { $cam[$k] = $trocas[$k] }
  $res = @{}
  foreach ($k in $itens) {
    if (-not $cam.ContainsKey($k)) { continue }
    try {
      $x = Arte-Resolver $cam[$k]
      $x.emCache = (Arte-EmCache $x)
      $res[$k] = $x
    } catch { $res[$k] = @{ erro = $_.Exception.Message } }
  }
  return $res
}

function Arte-ArquivoCache($item) { return (Join-Path $script:ARTE_CACHE ($item.caminho -replace '/', '\')) }
function Arte-EmCache($item) {
  $arq = Arte-ArquivoCache $item
  if (-not (Test-Path $arq)) { return $false }
  $meta = "$arq.meta"
  return ((Get-Item $arq).Length -eq $item.tamanho -and (Test-Path $meta) -and ((Get-Content $meta -Raw).Trim() -eq "$($item.tamanho)|$($item.data)"))
}

function Fmt-MB([int64]$n) { return ('{0:N0} MB' -f ($n / 1MB)) }

# Baixa para o cache (reaproveita se o arquivo do ARTE nao mudou). Devolve o caminho local.
function Arte-Baixar($item, [scriptblock]$log) {
  $arq = Arte-ArquivoCache $item
  if (Arte-EmCache $item) { if ($log) { & $log "  $($item.nome): ja esta no cache ($(Fmt-MB $item.tamanho), ARTE $($item.data))." }; return $arq }
  New-Item -ItemType Directory -Force -Path (Split-Path $arq) | Out-Null
  $parte = "$arq.part"
  if ($log) { & $log "  Baixando $($item.caminho) ($(Fmt-MB $item.tamanho))..." }
  $resp = Arte-Request $item.caminho
  $ini = Get-Date; $ultimo = $ini; $total = [int64]$item.tamanho; $lido = [int64]0; $marco = 10
  try {
    $in = $resp.GetResponseStream()
    $out = [IO.File]::Create($parte)
    try {
      $buf = New-Object byte[] (1MB)
      while (($n = $in.Read($buf, 0, $buf.Length)) -gt 0) {
        $out.Write($buf, 0, $n); $lido += $n
        $pct = if ($total -gt 0) { [int](100 * $lido / $total) } else { 0 }
        $agora = Get-Date
        if ($log -and ($pct -ge $marco -or ($agora - $ultimo).TotalSeconds -ge 15)) {
          $vel = $lido / [Math]::Max(1, ($agora - $ini).TotalSeconds)
          & $log ("    {0}% - {1} de {2} ({3:N1} MB/s)" -f $pct, (Fmt-MB $lido), (Fmt-MB $total), ($vel / 1MB))
          while ($marco -le $pct) { $marco += 10 }
          $ultimo = $agora
        }
      }
    } finally { $out.Close(); $in.Close() }
  } finally { $resp.Close() }
  if ($total -gt 0 -and $lido -ne $total) { Remove-Item $parte -Force -ErrorAction SilentlyContinue; throw "Download incompleto de $($item.nome) ($lido de $total bytes)." }
  if (Test-Path $arq) { Remove-Item $arq -Force }
  Move-Item $parte $arq
  (Get-Item $arq).LastWriteTimeUtc = [datetime]::Parse($item.data).ToUniversalTime()
  [IO.File]::WriteAllText("$arq.meta", "$($item.tamanho)|$($item.data)")
  if ($log) { & $log "  $($item.nome) baixado." }
  return $arq
}

# Extrai um .zip do cache em <zip>.d (reaproveita se ja extraido da mesma versao). Devolve a pasta.
function Arte-Extrair([string]$zip, [scriptblock]$log) {
  $dest = "$zip.d"; $marca = Join-Path $dest '.extraido'
  $assin = "$((Get-Item $zip).Length)|$((Get-Item $zip).LastWriteTimeUtc.Ticks)"
  if ((Test-Path $marca) -and ((Get-Content $marca -Raw).Trim() -eq $assin)) { return $dest }
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  if ($log) { & $log "  Extraindo $([IO.Path]::GetFileName($zip))..." }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest)
  [IO.File]::WriteAllText($marca, $assin)
  return $dest
}

# Baixa (e extrai) as pecas de uma release. Devolve hashtable item -> @{ arquivo; pasta; info }
# $trocas: item -> caminho no ARTE, no lugar do caminho da release
function Arte-Pacote([string]$release, [string[]]$itens, [scriptblock]$log, [hashtable]$trocas = @{}) {
  $cam = Arte-Caminhos $release
  foreach ($k in $trocas.Keys) { $cam[$k] = $trocas[$k] }
  $res = @{}
  foreach ($k in $itens) {
    if (-not $cam.ContainsKey($k)) { continue }
    if ($log) { & $log "${k}:" }
    $info = Arte-Resolver $cam[$k]
    $arq = Arte-Baixar $info $log
    $pasta = $null
    if ($arq -match '\.zip$') { $pasta = Arte-Extrair $arq $log }
    $res[$k] = @{ arquivo = $arq; pasta = $pasta; info = $info }
  }
  return $res
}

# ------------------------------------------------------------- troca de RPO de um ambiente existente
function Ler-Ini([string]$arq) {
  $sec = [ordered]@{}; $atual = ''
  foreach ($l in [IO.File]::ReadAllLines($arq, [Text.Encoding]::GetEncoding(1252))) {
    $t = $l.Trim()
    if ($t -match '^\[(.+)\]$') { $atual = $Matches[1]; if (-not $sec.Contains($atual)) { $sec[$atual] = @{} }; continue }
    if ($atual -and $t -match '^([^;=][^=]*?)\s*=\s*(.*)$') { $sec[$atual][$Matches[1].ToLower()] = $Matches[2].Trim() }
  }
  return $sec
}

function Pasta-Servico([string]$servico) {
  $s = Get-CimInstance Win32_Service -Filter "Name='$($servico -replace "'", "''")'" -ErrorAction SilentlyContinue
  if (-not $s) { throw "Servico $servico nao existe." }
  $p = "$($s.PathName)".Trim()
  if ($p.StartsWith('"')) { $exe = $p.Substring(1, $p.IndexOf('"', 1) - 1) } else { $exe = ($p -split '\s+')[0] }
  return (Split-Path $exe)
}

# RPOs usados pelo AppServer de uma pasta: @{ arquivo; linguagem; ambientes }
function Rpos-Da-Pasta([string]$dir) {
  $ini = Join-Path $dir 'appserver.ini'
  if (-not (Test-Path $ini)) { throw "appserver.ini nao encontrado em $dir" }
  $sec = Ler-Ini $ini
  $mapa = @{}
  foreach ($nome in $sec.Keys) {
    $s = $sec[$nome]
    if (-not $s.ContainsKey('sourcepath')) { continue }
    $src = $s['sourcepath']
    if (-not [IO.Path]::IsPathRooted($src)) { $src = Join-Path $dir $src }
    $ling = if ($s.ContainsKey('rpolanguage')) { $s['rpolanguage'].ToLower() } else { 'portuguese' }
    $letra = @{ multi = 'm'; portuguese = 'p'; english = 'e'; spanish = 's' }[$ling]
    if (-not $letra) { $letra = 'm' }
    $ver = if ($s.ContainsKey('rpoversion')) { $s['rpoversion'] } else { '120' }
    $arq = Join-Path $src "ttt$letra$ver.rpo"
    $k = $arq.ToLower()
    if (-not $mapa.ContainsKey($k)) { $mapa[$k] = @{ arquivo = $arq; linguagem = $ling; ambientes = @() } }
    $mapa[$k].ambientes += $nome
  }
  if (-not $mapa.Count) { throw "Nenhum ambiente com SourcePath em $ini" }
  return @($mapa.Values)
}
function Rpos-Do-Servico([string]$servico) { return (Rpos-Da-Pasta (Pasta-Servico $servico)) }

function Esperar-Servico([string]$servico, [string]$estado, [int]$seg = 90) {
  for ($i = 0; $i -lt $seg; $i++) {
    if ((Get-Service $servico).Status -eq $estado) { return $true }
    Start-Sleep 1
  }
  return $false
}

# Caminho proprio do RPO destes ambientes (rpoPorAmbiente do arte-releases.json) ou '' = o da release
function Rpo-CaminhoProprio($rpos) {
  $mapa = (Arte-Config).rpoPorAmbiente
  $nomes = @($rpos | ForEach-Object { $_.ambientes })
  $achados = @($nomes | ForEach-Object { if ($mapa -and $mapa.$_) { "$($mapa.$_)" } else { '' } } | Select-Object -Unique)
  if ($achados.Count -gt 1) { throw "Os ambientes $($nomes -join ', ') estao no mesmo AppServer, mas tem RPOs diferentes em rpoPorAmbiente (arte-releases.json)." }
  return "$($achados[0])"
}

# RPOs da automacao (engenharia/automacao/repositorio/{pais}/12.1.REL/{d1|d1_tss|...}/tttm120.rpo).
# Na tela a escolha trafega como 'auto/{pais}/{pasta}'; '' = o RPO da release (ou o rpoPorAmbiente)
$script:ARTE_AUTO = 'engenharia/automacao/repositorio/'
function Arte-RposAutomacao([string]$release, [string]$pais = 'bra') {
  if ($pais -notmatch '^[a-z]{3}$') { throw "Pais invalido: $pais" }
  $base = "$($script:ARTE_AUTO)$pais/12.1.$release/"
  # pais sem a pasta da release = lista vazia
  try { $dirs = @(Arte-Listar $base | Where-Object { $_.is_dir -or "$($_.name)".EndsWith('/') }) }
  catch { if ("$_" -like 'Nao existe no ARTE*') { return @() } else { throw } }
  $l = foreach ($d in $dirs) {
    $sub = "$($d.name)".TrimEnd('/')
    if ($sub -notmatch '^[A-Za-z0-9_.-]+$') { continue }
    $f = @(Arte-Listar "$base$sub/" | Where-Object { "$($_.name)" -eq 'tttm120.rpo' }) | Select-Object -First 1
    if ($f) { @{ rpo = "auto/$pais/$sub"; pasta = $sub; caminho = "$base$sub/tttm120.rpo"; tamanho = [int64]$f.size; data = "$($f.mod_time)" } }
  }
  return @($l | Sort-Object { $_.pasta })
}
# paises com pasta na automacao (arg, bol, bra, chi, col, mex, par, per...)
function Arte-PaisesAutomacao {
  return @(Arte-Listar $script:ARTE_AUTO | Where-Object { $_.is_dir -or "$($_.name)".EndsWith('/') } |
      ForEach-Object { "$($_.name)".TrimEnd('/').ToLower() } | Where-Object { $_ -match '^[a-z]{3}$' } | Sort-Object)
}
function Arte-CaminhoRpo([string]$release, [string]$escolha) {
  if (-not $escolha) { return '' }
  if ($escolha -notmatch '^auto/([a-z]{3})/([A-Za-z0-9_.-]+)$') { throw "RPO invalido: $escolha" }
  return "$($script:ARTE_AUTO)$($Matches[1])/12.1.$release/$($Matches[2])/tttm120.rpo"
}

# --- RPO em 2 tempos: preparar (baixa, sem parar nada) e aplicar (com o AppServer parado)
# $escolha: '' = RPO da release (ou o rpoPorAmbiente); 'auto/{pais}/{pasta}' = da pasta da automacao
function Rpo-Preparar([string]$release, [string]$dirApp, [scriptblock]$log, [string]$escolha = '') {
  $rpos = Rpos-Da-Pasta $dirApp
  foreach ($r in $rpos) {
    if ($r.linguagem -ne 'multi') { throw "O ambiente $($r.ambientes -join ', ') usa RpoLanguage=$($r.linguagem), mas o RPO D-1 do ARTE e multi-idioma (tttm120.rpo). Ajuste o RpoLanguage para multi." }
  }
  $trocas = @{}
  if ($escolha) {
    $trocas.rpo = Arte-CaminhoRpo $release $escolha
    & $log "Verificando o RPO da automacao no ARTE: $($trocas.rpo)"
  } else {
    & $log "Verificando o RPO D-1 da release $release no ARTE..."
    $proprio = Rpo-CaminhoProprio $rpos
    if ($proprio) { $trocas.rpo = $proprio; & $log "Esta base usa um caminho proprio de RPO: $proprio" }
  }
  $p = Arte-Pacote $release @('rpo') $log $trocas
  $novo = $p.rpo.arquivo
  $pend = @($rpos | Where-Object { -not (Mesmo-Arquivo $novo $_.arquivo) })
  return @{ novo = $novo; info = $p.rpo.info; pendentes = $pend }
}
function Rpo-Aplicar($prep, [scriptblock]$log) {
  foreach ($r in $prep.pendentes) {
    $bak = "$($r.arquivo).bak"
    if (Test-Path $r.arquivo) {
      if (Test-Path $bak) { Remove-Item $bak -Force }
      Move-Item $r.arquivo $bak
      & $log "RPO anterior guardado em $bak"
    }
    & $log "Copiando o RPO novo para $($r.arquivo) (ambientes $($r.ambientes -join ', '))..."
    Copy-Item $prep.novo $r.arquivo -Force
  }
  & $log "RPO atualizado: $($prep.info.caminho) de $($prep.info.data)."
}

function Trocar-Rpo([string]$release, [string]$servico, [scriptblock]$log) {
  if (-not $log) { $log = { param($m) Write-Host $m } }
  & $log "Release $release - servico $servico"
  $prep = Rpo-Preparar $release (Pasta-Servico $servico) $log
  if (-not $prep.pendentes.Count) { & $log "O RPO ja esta na versao do ARTE ($($prep.info.data)). Nada a fazer."; return }
  $estava = (Get-Service $servico).Status
  if ($estava -ne 'Stopped') {
    & $log "Parando $servico..."
    Stop-Service $servico -Force -ErrorAction SilentlyContinue -WarningAction SilentlyContinue
    if (-not (Esperar-Servico $servico 'Stopped' 120)) { throw "O servico $servico nao parou." }
    Start-Sleep 2
  }
  try { Rpo-Aplicar $prep $log }
  finally {
    if ($estava -eq 'Running') {
      & $log "Iniciando $servico..."
      Start-Service $servico -WarningAction SilentlyContinue
      if (-not (Esperar-Servico $servico 'Running' 60)) { & $log "AVISO: $servico nao voltou a rodar; veja o console.log." }
    }
  }
}

# ------------------------------------------------------------- troca de binarios de um ambiente existente
function Mesmo-Arquivo([string]$a, [string]$b) {
  if (-not (Test-Path $a) -or -not (Test-Path $b)) { return $false }
  $x = Get-Item $a; $y = Get-Item $b
  return ($x.Length -eq $y.Length -and $x.LastWriteTimeUtc -eq $y.LastWriteTimeUtc)
}
# o VersionInfo dos binarios TOTVS e fixo (1.0.0.1 / 25.3.1.x): mostra a data do arquivo
function Versao-Exe([string]$exe) {
  if (-not (Test-Path $exe)) { return '(nao existe)' }
  return ('arquivo de ' + (Get-Item $exe).LastWriteTime.ToString('dd/MM/yyyy'))
}

# versao real do AppServer (ex.: 24.3.1.11): fica como texto dentro do appserver.exe. '' = nao achou
function Versao-AppServer([string]$exe) {
  if (-not (Test-Path -LiteralPath $exe)) { return '' }
  $t = [Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($exe))
  return [regex]::Match($t, '\b2\d\.\d\.\d\.\d{1,2}(_(rc|ts)\d+)?\b').Value
}
# pasta builds/ do AppServer da release (uma subpasta por versao), tirada do caminho do arte-releases.json
function Arte-PastaBuilds([string]$release) { return "$(Arte-PastaLinha $release)builds/" }
function Arte-PastaLinha([string]$release) {
  $c = (Arte-Caminhos $release)['appserver']
  if ($c -notmatch '^(.+/windows/64)/') { throw "Nao sei onde ficam as versoes do AppServer da release $release." }
  return "$($Matches[1])/"
}
# versoes do AppServer que estao agora na pasta next/ do ARTE, da mais nova para a mais antiga.
# Ha dois formatos de nome: appserver-X-winx64.zip e AA-MM-DD-P12_APPSERVER_BUILD-X_WINDOWS_X64.ZIP (-dbg fica fora)
function Arte-VersoesNext([string]$release) {
  $pasta = "$(Arte-PastaLinha $release)next/"
  $vistas = @{}
  $l = @(Arte-Listar $pasta | Where-Object { -not $_.is_dir } | Sort-Object { $_.name -notlike 'appserver-*' } | ForEach-Object {
      if ("$($_.name)" -match '(?:^appserver-|_BUILD-)((\d+(?:\.\d+){3})(?:_(rc|ts)(\d+))?)(?:-winx64|_WINDOWS_X64)\.zip$') {
        $v = $Matches[1].ToLower(); $tipo = "$($Matches[3])".ToLower()
        if (-not $vistas[$v]) {
          $vistas[$v] = $true
          $ord = switch ($tipo) { 'ts' { [int]$Matches[4] } 'rc' { 1000 + [int]$Matches[4] } default { 9999 } }
          [pscustomobject]@{ versao = $v; tipo = $tipo; num = [version]$Matches[2]; ord = $ord; caminho = $pasta + $_.name; data = "$($_.mod_time)" }
        }
      }
    })
  return @($l | Sort-Object num, ord -Descending | ForEach-Object { @{ versao = "next/$($_.versao)"; rc = ($_.tipo -eq 'rc'); ts = ($_.tipo -eq 'ts'); caminho = $_.caminho; data = $_.data } })
}
# caminho no ARTE do zip de uma versao escolhida na tela: 'next/X' = pasta next/; 'X' = pasta builds/
function Arte-CaminhoVersao([string]$release, [string]$versao) {
  if ($versao -notmatch '^(next/)?\d+(\.\d+){3}(_(rc|ts)\d+)?$') { throw "Versao invalida: $versao" }
  if (-not $versao.StartsWith('next/')) { return "$(Arte-PastaBuilds $release)$versao/appserver.zip" }
  $x = Arte-VersoesNext $release | Where-Object { $_.versao -eq $versao } | Select-Object -First 1
  if (-not $x) { throw "O AppServer $($versao.Substring(5)) nao esta mais na pasta next do ARTE (release $release). Escolha a versao de novo." }
  return $x.caminho
}
# confere se o pacote baixado traz mesmo a versao pedida. Devolve o appserver.exe
function Conferir-Versao([string]$pasta, [string]$versao) {
  $exe = Get-ChildItem $pasta -Recurse -Filter appserver.exe | Where-Object { $_.FullName -notmatch '\\debug\\' } | Select-Object -First 1
  if (-not $exe) { throw 'appserver.exe nao encontrado no pacote do ARTE.' }
  $real = Versao-AppServer $exe.FullName
  if ($real -ne ($versao -replace '^next/', '')) { throw "O pacote $versao do ARTE traz o AppServer '$real'. Nada foi trocado." }
  return $exe
}
# versoes do AppServer guardadas no ARTE, da mais nova para a mais antiga (sem as de teste _tsNN)
function Arte-VersoesAppServer([string]$release) {
  $l = @(Arte-Listar (Arte-PastaBuilds $release) | Where-Object { $_.is_dir } | ForEach-Object {
      $n = "$($_.name)".TrimEnd('/')
      if ($n -match '^(\d+(?:\.\d+){3})(?:_rc(\d+))?$') {
        # a final vem depois das candidatas (rc) do mesmo numero
        [pscustomobject]@{ versao = $n; rc = [bool]$Matches[2]; num = [version]$Matches[1]; ord = $(if ($Matches[2]) { [int]$Matches[2] } else { 9999 }) }
      }
    })
  return @($l | Sort-Object num, ord -Descending | ForEach-Object { @{ versao = $_.versao; rc = $_.rc } })
}

# o que nunca vai de uma pasta de AppServer para outra: INIs e o que o AppServer cria rodando
# (logs, dumps, locks, atalhos) e os RPOs da base (o tlpp.rpo e binario e vai junto)
$script:LIXO_APP = @('*.ini', '*.ini.*', '*.log', '*.lck', '*.dmp', '*.lnk', 'console.bak', 'file', 'diagnostics.json', 'mpupddistri.*', '.dyncall-*', '.extraido', 'appserver.rpo', 'custom.rpo', '*_old.rpo')
$script:LIXO_DIRS = @('logs')
function E-Lixo([string]$rel) {
  $n = [IO.Path]::GetFileName($rel)
  foreach ($p in $script:LIXO_APP) { if ($n -like $p) { return $true } }
  return (($rel -split '\\')[0] -in $script:LIXO_DIRS -and $rel.Contains('\'))
}
function Mesma-Pasta-Arte([string]$a, [string]$b) {
  if (-not $a -or -not $b) { return $false }
  return ($a.TrimEnd('\').ToLower() -eq $b.TrimEnd('\').ToLower())
}
function Args-Lixo { return @('/XF') + $script:LIXO_APP + @('/XD') + $script:LIXO_DIRS }

# Copia o pacote $origem por cima de $destino (sem .ini). Antes guarda em $bak os arquivos que serao
# sobrescritos (sem .pdb); se a copia falhar, devolve esses arquivos.
function Atualizar-Pasta([string]$origem, [string]$destino, [string]$bak, [scriptblock]$log) {
  if (Test-Path $bak) { Remove-Item $bak -Recurse -Force }
  $n = 0
  foreach ($f in Get-ChildItem $origem -Recurse -File) {
    $rel = $f.FullName.Substring($origem.TrimEnd('\').Length).TrimStart('\')
    if ((E-Lixo $rel) -or $f.Extension -eq '.pdb') { continue }
    $alvo = Join-Path $destino $rel
    if (Test-Path $alvo) {
      $b = Join-Path $bak $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $b) | Out-Null
      Copy-Item $alvo $b -Force; $n++
    }
  }
  & $log "  $n arquivo(s) atuais guardados em $bak"
  $ex = Args-Lixo
  $saida = & robocopy.exe $origem $destino /E /R:3 /W:2 /NFL /NDL /NJH /NJS /NP @ex
  if ($LASTEXITCODE -ge 8) {
    if (Test-Path $bak) { & robocopy.exe $bak $destino /E /R:3 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null }
    throw "Falha ao copiar para $destino (robocopy $LASTEXITCODE): $($saida -join ' ')"
  }
}

# Da ao usuario atual controle total HERDAVEL na pasta. O app roda elevado (e o servico como
# LocalSystem): o que ele ou o AppServer cria fica com dono Administradores. Em discos cuja raiz
# usa CREATOR OWNER (ex.: D:\ com Users so leitura), essas pastas ficavam sem acesso para o usuario.
# A regra herdavel na raiz da base vale para o que ja existe e para o que for criado depois.
function Garantir-Permissao([string]$pasta, [scriptblock]$log) {
  if (-not $pasta -or -not (Test-Path -LiteralPath $pasta -PathType Container)) { return }
  try {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $herda = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    $total = [Security.AccessControl.FileSystemRights]::FullControl
    $acl = Get-Acl -LiteralPath $pasta
    $ja = @($acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]) | Where-Object {
      $_.IdentityReference -eq $sid -and $_.AccessControlType -eq 'Allow' -and
      ($_.FileSystemRights -band $total) -eq $total -and ($_.InheritanceFlags -band $herda) -eq $herda })
    if ($ja.Count) { return }
    if ($log) { & $log "Ajustando permissoes de $pasta para o usuario $env:USERNAME..." }
    $saida = & icacls.exe $pasta /grant "*$($sid.Value):(OI)(CI)F" /C /Q 2>&1
    if ($LASTEXITCODE -ne 0 -and $log) { & $log "AVISO: icacls em $pasta retornou $LASTEXITCODE`: $($saida -join ' ')" }
  } catch { if ($log) { & $log "AVISO: nao consegui ajustar as permissoes de ${pasta}: $($_.Exception.Message)" } }
}

function Parar-Servico([string]$s, [scriptblock]$log) {
  if (-not $s -or -not (Get-Service $s -ErrorAction SilentlyContinue)) { return $false }
  if ((Get-Service $s).Status -eq 'Stopped') { return $false }
  & $log "Parando $s..."
  Stop-Service $s -Force -ErrorAction SilentlyContinue -WarningAction SilentlyContinue
  if (-not (Esperar-Servico $s 'Stopped' 120)) { throw "O servico $s nao parou." }
  return $true
}
function Subir-Servico([string]$s, [scriptblock]$log) {
  & $log "Iniciando $s..."
  try { Start-Service $s -WarningAction SilentlyContinue } catch { & $log "AVISO: falha ao iniciar ${s}: $($_.Exception.Message)" }
  if (-not (Esperar-Servico $s 'Running' 60)) { & $log "AVISO: $s nao voltou a rodar; veja o console.log." }
}

# --- binarios em 2 tempos: planejar (baixa e compara, sem parar nada) e aplicar (com tudo parado)
# AppServer + webapp.dll + web-agent pela release; DBAccess (sempre o mais recente) se $dirDb for informado.
# $appLocal: pasta de um AppServer ja existente na maquina (no lugar do AppServer do ARTE); a webapp.dll
# dessa pasta vai junto, e o ARTE so entra com o que faltar.
# $versao: versao especifica do AppServer ('X' = pasta builds/ do ARTE, 'next/X' = pasta next/). Troca SO o AppServer.
function Binarios-Planejar([string]$release, [string]$dirApp, [string]$dirDb, [scriptblock]$log, [string]$appLocal = '', [string]$versao = '') {
  if ($versao) { return (Binarios-PlanejarVersao $release $dirApp $versao $log) }
  & $log "Release $release - AppServer em $dirApp$(if ($dirDb) { " - DBAccess em $dirDb" })"
  $dllLocal = $null
  if ($appLocal) {
    $appLocal = $appLocal.TrimEnd('\')
    if (-not (Test-Path -LiteralPath (Join-Path $appLocal 'appserver.exe'))) { throw "Nao achei o appserver.exe em $appLocal." }
    if (Mesma-Pasta-Arte $appLocal $dirApp) { throw 'A pasta escolhida e a propria pasta do AppServer desta base.' }
    & $log "AppServer da pasta local $appLocal (sem os INIs, logs e RPOs dela)"
    $f = Join-Path $appLocal 'webapp.dll'; if (Test-Path -LiteralPath $f) { $dllLocal = Get-Item -LiteralPath $f }
  }
  $itens = @('webagent'); if (-not $appLocal) { $itens += 'appserver' }; if (-not $dllLocal) { $itens += 'webapp' }; if ($dirDb) { $itens += 'dbaccess' }
  & $log 'Verificando os binarios no ARTE...'
  $p = Arte-Pacote $release $itens $log
  $pl = @{ p = $p; dirApp = $dirApp; dirDb = $dirDb; fazDb = $false; appLocal = $appLocal }
  if ($appLocal) {
    $exeApp = Get-Item -LiteralPath (Join-Path $appLocal 'appserver.exe')
    $pl.verApp = "pasta local, $(Versao-Exe $exeApp.FullName)"
  } else {
    $exeApp = Get-ChildItem $p.appserver.pasta -Recurse -Filter appserver.exe | Where-Object { $_.FullName -notmatch '\\debug\\' } | Select-Object -First 1
    if (-not $exeApp) { throw 'appserver.exe nao encontrado no pacote do ARTE.' }
    $pl.verApp = $p.appserver.info.versao
  }
  $pl.srcApp = Split-Path $exeApp.FullName
  # webapp.dll da pasta local ja vai na copia do AppServer
  $pl.dll = if ($dllLocal) { $null } else { Get-ChildItem $p.webapp.pasta -Recurse -Filter webapp.dll | Select-Object -First 1 }
  $pl.setup = Get-ChildItem $p.webagent.pasta -Recurse -File -Include *.exe, *.msi | Select-Object -First 1
  $pl.pastaWa = @('web-agent', 'webagent') | ForEach-Object { Join-Path (Split-Path $dirApp) $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $pl.pastaWa) { $pl.pastaWa = Join-Path (Split-Path $dirApp) 'web-agent' }
  $pl.fazApp = -not (Mesmo-Arquivo $exeApp.FullName (Join-Path $dirApp 'appserver.exe'))
  $pl.fazWeb = [bool]($pl.dll -and -not (Mesmo-Arquivo $pl.dll.FullName (Join-Path $dirApp 'webapp.dll')))
  $pl.fazWa = [bool]($pl.setup -and -not (Test-Path (Join-Path $pl.pastaWa $pl.setup.Name)))
  if ($dirDb) {
    $exeDb = Get-ChildItem $p.dbaccess.pasta -Recurse -Filter dbaccess64.exe | Where-Object { $_.FullName -notmatch '\\debug\\' } | Select-Object -First 1
    $pl.srcDb = Split-Path $exeDb.FullName
    $pl.fazDb = -not (Mesmo-Arquivo $exeDb.FullName (Join-Path $dirDb 'dbaccess64.exe'))
  }
  & $log ("AppServer: {0} -> {1}{2}" -f (Versao-Exe (Join-Path $dirApp 'appserver.exe')), $pl.verApp, $(if ($pl.fazApp) { '' } else { ' (ja atualizado)' }))
  if ($dllLocal) { & $log 'WebApp: a webapp.dll da pasta local vai junto com o AppServer' }
  else { & $log ("WebApp: {0}{1}" -f $p.webapp.info.versao, $(if ($pl.fazWeb) { '' } else { ' (ja atualizado)' })) }
  if ($dirDb) { & $log ("DBAccess: {0} -> {1}{2}" -f (Versao-Exe (Join-Path $dirDb 'dbaccess64.exe')), $p.dbaccess.info.versao, $(if ($pl.fazDb) { '' } else { ' (ja atualizado)' })) }
  & $log ("Web-agent: {0}{1}" -f $pl.setup.Name, $(if ($pl.fazWa) { " -> $($pl.pastaWa)" } else { ' (ja atualizado)' }))
  # o web-agent e so o instalador: ja atualiza aqui, sem parar nada
  if ($pl.fazWa) {
    New-Item -ItemType Directory -Force -Path $pl.pastaWa | Out-Null
    Get-ChildItem $pl.pastaWa -File | Where-Object { $_.Name -match '^web-?agent.*(setup\.exe|\.msi)$' } | Remove-Item -Force
    Copy-Item $pl.setup.FullName $pl.pastaWa -Force
    & $log "Instalador do web-agent atualizado em $($pl.pastaWa)"
  }
  $pl.precisaParar = ($pl.fazApp -or $pl.fazWeb -or $pl.fazDb)
  return $pl
}
function Binarios-PlanejarVersao([string]$release, [string]$dirApp, [string]$versao, [scriptblock]$log) {
  $caminho = Arte-CaminhoVersao $release $versao
  & $log "Release $release - AppServer $versao em $dirApp (DBAccess e web-agent ficam como estao)"
  $p = Arte-Pacote $release @('appserver') $log @{ appserver = $caminho }
  $exe = Conferir-Versao $p.appserver.pasta $versao
  $atual = Versao-AppServer (Join-Path $dirApp 'appserver.exe')
  $faz = -not (Mesmo-Arquivo $exe.FullName (Join-Path $dirApp 'appserver.exe'))
  & $log "AppServer: $atual -> $versao$(if (-not $faz) { ' (ja e essa versao)' })"
  return @{ p = $p; dirApp = $dirApp; dirDb = ''; srcApp = (Split-Path $exe.FullName); verApp = $versao; fazApp = $faz; fazWeb = $false; fazDb = $false; fazWa = $false; precisaParar = $faz }
}
function Binarios-Aplicar($pl, [scriptblock]$log) {
  $dirApp = $pl.dirApp
  if ($pl.fazApp) {
    & $log "Atualizando o AppServer ($($pl.verApp))..."
    Atualizar-Pasta $pl.srcApp $dirApp ($dirApp.TrimEnd('\') + '_bak_binarios') $log
  }
  if ($pl.fazWeb) {
    & $log "Atualizando a webapp.dll ($($pl.p.webapp.info.versao))..."
    $bakDll = ($dirApp.TrimEnd('\') + '_bak_binarios')
    New-Item -ItemType Directory -Force -Path $bakDll | Out-Null
    if (Test-Path (Join-Path $dirApp 'webapp.dll')) { Copy-Item (Join-Path $dirApp 'webapp.dll') $bakDll -Force }
    Copy-Item $pl.dll.FullName (Join-Path $dirApp 'webapp.dll') -Force
  }
  if ($pl.fazDb) {
    & $log "Atualizando o DBAccess ($($pl.p.dbaccess.info.versao))..."
    Atualizar-Pasta $pl.srcDb $pl.dirDb ($pl.dirDb.TrimEnd('\') + '_bak_binarios') $log
  }
  & $log 'Binarios atualizados. Os arquivos anteriores ficaram nas pastas *_bak_binarios.'
}

# Versao por servicos (Protheus_Bases.bat / Painel antigo).
# $outros = servicos de AppServer de outras bases que usam o mesmo DBAccess (param e voltam junto).
function Trocar-Binarios([string]$release, [string]$svcApp, [string]$svcDb, [string[]]$outros, [scriptblock]$log) {
  if (-not $log) { $log = { param($m) Write-Host $m } }
  $dirApp = Pasta-Servico $svcApp
  $dirDb = if ($svcDb -and (Get-Service $svcDb -ErrorAction SilentlyContinue)) { Pasta-Servico $svcDb } else { $null }
  $pl = Binarios-Planejar $release $dirApp $dirDb $log
  if (-not $pl.precisaParar) { & $log $(if ($pl.fazWa) { 'Binarios atualizados.' } else { 'Os binarios ja estao na versao do ARTE. Nada a fazer.' }); return }
  $parados = New-Object Collections.ArrayList
  try {
    $apps = @($svcApp); if ($pl.fazDb) { $apps += @($outros | Where-Object { $_ }) }
    foreach ($s in $apps) { if (Parar-Servico $s $log) { [void]$parados.Add($s) } }
    if ($pl.fazDb -and (Parar-Servico $svcDb $log)) { [void]$parados.Insert(0, $svcDb) }
    Start-Sleep 2
    Binarios-Aplicar $pl $log
  } finally {
    foreach ($s in $parados) { Subir-Servico $s $log; if ($s -eq $svcDb) { Start-Sleep 3 } }
  }
}

# ------------------------------------------------------------- execucao direta
if ($Acao) {
  $ErrorActionPreference = 'Stop'
  try {
    switch ($Acao.ToLower()) {
      'trocar-rpo' {
        if (-not $Release) { throw 'Informe -Release (ex.: 2510).' }
        if (-not $Servico) { throw 'Informe -Servico (servico do AppServer).' }
        Trocar-Rpo $Release $Servico { param($m) Write-Host $m }
      }
      'trocar-binarios' {
        if (-not $Release) { throw 'Informe -Release (ex.: 2510).' }
        if (-not $Servico) { throw 'Informe -Servico (servico do AppServer).' }
        Trocar-Binarios $Release $Servico $ServicoDb @($Outros -split '[\s,;]+' | Where-Object { $_ }) { param($m) Write-Host $m }
      }
      'info' { Arte-Info $Release | ConvertTo-Json -Depth 5 }
      'login' { & (Join-Path $script:ARTE_APP 'arte-login.ps1') }
      default { throw "Acao invalida: $Acao (use trocar-rpo, trocar-binarios, info ou login)." }
    }
    exit 0
  } catch {
    Write-Host ('ERRO: ' + $_.Exception.Message)
    exit 1
  }
}
