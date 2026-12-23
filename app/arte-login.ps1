# Grava o login do ARTE (arte.engpro.totvs.com.br) para o usuario atual do Windows.
# A senha fica criptografada com DPAPI: so este usuario, nesta maquina, consegue ler.
# Janela propria (WinForms), sem console: o servidor abre este script com -WindowStyle Hidden.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$dir = Join-Path $env:APPDATA 'CriadorAmbientes'
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
$arq = Join-Path $dir 'arte.cred.xml'
$URL = 'https://arte.engpro.totvs.com.br/tec/'

# acentos via codigo (os .ps1 ficam em ASCII para o PowerShell 5.1)
$a = [char]0xE1; $e = [char]0xE9; $c = [char]0xE7; $o = [char]0xF3
$T_USU = "Usu${a}rio"
$T_DESC = "Informe o seu usu${a}rio e senha do ARTE (arte.engpro.totvs.com.br). A senha fica criptografada para o seu usu${a}rio do Windows."

$usuAtual = ''
if (Test-Path $arq) { try { $usuAtual = (Import-Clixml $arq).UserName } catch {} }

function Testar([string]$u, [string]$p) {
  $r = [Net.HttpWebRequest]::Create($URL)
  $r.Method = 'GET'; $r.Timeout = 15000; $r.Accept = 'application/json'
  $r.Headers['Authorization'] = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("${u}:${p}"))
  try { $resp = $r.GetResponse(); $resp.Close(); return 'ok' }
  catch [Net.WebException] {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { return 'senha' }
    return "rede: $($_.Exception.Message)"
  }
}

$f = New-Object Windows.Forms.Form -Property @{
  Text = 'Login do ARTE'; FormBorderStyle = 'FixedDialog'; MaximizeBox = $false; MinimizeBox = $false
  StartPosition = 'CenterScreen'; TopMost = $true; AutoScaleMode = 'Dpi'
  AutoSize = $true; AutoSizeMode = 'GrowAndShrink'; Padding = (New-Object Windows.Forms.Padding 14)
  Font = (New-Object Drawing.Font 'Segoe UI', 9.5)
}
# layout automatico: cresce conforme o texto e a escala do Windows (nada de tamanho fixo)
$tl = New-Object Windows.Forms.TableLayoutPanel -Property @{ ColumnCount = 1; AutoSize = $true; AutoSizeMode = 'GrowAndShrink'; Dock = 'Fill' }
$larg = 380
$lDesc = New-Object Windows.Forms.Label -Property @{ Text = $T_DESC; AutoSize = $true; MaximumSize = (New-Object Drawing.Size $larg, 0); Margin = '0,0,0,10' }
$lUsu = New-Object Windows.Forms.Label -Property @{ Text = $T_USU; AutoSize = $true; Margin = '0,0,0,2' }
$tUsu = New-Object Windows.Forms.TextBox -Property @{ Width = $larg; Text = $usuAtual; Margin = '0,0,0,8' }
$lPwd = New-Object Windows.Forms.Label -Property @{ Text = 'Senha'; AutoSize = $true; Margin = '0,0,0,2' }
$tPwd = New-Object Windows.Forms.TextBox -Property @{ Width = $larg; UseSystemPasswordChar = $true; Margin = '0,0,0,6' }
$lMsg = New-Object Windows.Forms.Label -Property @{ AutoSize = $true; MaximumSize = (New-Object Drawing.Size $larg, 0); MinimumSize = (New-Object Drawing.Size $larg, 20); ForeColor = [Drawing.Color]::Firebrick; Margin = '0,0,0,8' }
$fl = New-Object Windows.Forms.FlowLayoutPanel -Property @{ FlowDirection = 'RightToLeft'; AutoSize = $true; AutoSizeMode = 'GrowAndShrink'; Anchor = 'Right'; Margin = (New-Object Windows.Forms.Padding 0) }
$bCan = New-Object Windows.Forms.Button -Property @{ Text = 'Cancelar'; AutoSize = $true; MinimumSize = (New-Object Drawing.Size 90, 30); DialogResult = 'Cancel' }
$bOk = New-Object Windows.Forms.Button -Property @{ Text = 'Entrar'; AutoSize = $true; MinimumSize = (New-Object Drawing.Size 90, 30) }
$fl.Controls.AddRange(@($bCan, $bOk))
$tl.Controls.AddRange(@($lDesc, $lUsu, $tUsu, $lPwd, $tPwd, $lMsg, $fl))
$f.Controls.Add($tl)
$f.AcceptButton = $bOk; $f.CancelButton = $bCan

$bOk.Add_Click({
    if (-not $tUsu.Text.Trim() -or -not $tPwd.Text) { $lMsg.Text = "Preencha usu${a}rio e senha."; return }
    $f.UseWaitCursor = $true; $bOk.Enabled = $false; $lMsg.ForeColor = [Drawing.Color]::DimGray; $lMsg.Text = 'Conferindo no ARTE...'; $f.Refresh()
    $res = Testar $tUsu.Text.Trim() $tPwd.Text
    $f.UseWaitCursor = $false; $bOk.Enabled = $true; $lMsg.ForeColor = [Drawing.Color]::Firebrick
    if ($res -eq 'senha') { $lMsg.Text = "Usu${a}rio ou senha inv${a}lidos."; $tPwd.SelectAll(); $tPwd.Focus(); return }
    if ($res -ne 'ok') {
      $q = [Windows.Forms.MessageBox]::Show($f, "N${a}o consegui falar com o ARTE para conferir a senha (VPN?).`n`n$res`n`nGravar mesmo assim?", 'Login do ARTE', 'YesNo', 'Warning')
      if ($q -ne 'Yes') { return }
    }
    $sec = ConvertTo-SecureString $tPwd.Text -AsPlainText -Force
    (New-Object Management.Automation.PSCredential ($tUsu.Text.Trim(), $sec)) | Export-Clixml -Path $arq
    $f.DialogResult = 'OK'; $f.Close()
  })
$f.Add_Shown({ $f.Activate(); if ($usuAtual) { $tPwd.Focus() } else { $tUsu.Focus() } })
$r = $f.ShowDialog()
if ($r -eq 'OK') { exit 0 } else { exit 1 }
