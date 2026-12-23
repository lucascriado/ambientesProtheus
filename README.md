# Criador de Ambientes Protheus

App local para Windows que cria, sobe e mantém bases Protheus pelo navegador: AppServer, DBAccess, WebApp, RPO, banco,
ODBC e serviços, sem montar nada à mão.

O servidor e a tela são em TypeScript e rodam direto no Node.js, sem compilar e sem dependências. O que mexe no Windows,
no banco e no ARTE é PowerShell 5.1.

## O que ele faz

- **Minhas bases:** encontra as bases de uma pasta e mostra um card para cada uma. Dá para subir (como serviço ou em
  console), desligar, abrir programas no WebApp, editar os INIs, atualizar RPO e binários e gravar ou restaurar uma base limpa.
- **Nova base:** monta um ambiente completo em seis passos, com binários baixados do ARTE ou que já estão na máquina.
- **Erros:** lê os `erro_*.log` da pasta `fw_error_log` e mostra mensagem, fonte, linha, pilha de chamadas, variáveis e
  tabelas abertas, com busca.

## Requisitos

- Windows 10 ou 11, com PowerShell 5.1 (já vem no Windows) e usuário administrador.
- [Node.js](https://nodejs.org) 22.18 ou mais novo: `winget install OpenJS.NodeJS.LTS`
- SQL Server com `sqlcmd`, ou PostgreSQL.
- Driver ODBC de 64 bits do banco (ODBC Driver 17/18 for SQL Server ou psqlODBC ANSI).
- Para baixar do ARTE: acesso à rede (ou VPN) da TOTVS e login próprio. Sem isso, use a opção "Arquivos locais".
- Espaço em disco: cerca de 1,5 GB de cache, mais 2 GB por ambiente.

Este repositório não inclui binários, RPO nem credenciais da TOTVS.

## Como usar

```
git clone https://github.com/lucascriado/ambientesProtheus.git
cd ambientesProtheus
CriadorAmbientes.bat
```

O `.bat` pede administrador e abre o navegador. Mantenha a janela preta aberta enquanto usa o app.

### Já tenho bases na máquina

1. Na primeira vez, informe a pasta onde elas ficam (ex.: `C:\Ambientes`).
2. Em **Minhas bases**, escolha a release no card.
3. Clique em **Subir como serviço** ou **Subir em console**.

### Quero criar uma base

1. Abra **Nova base** e dê um nome.
2. Em **Binários**, faça o login do ARTE e escolha a release, ou aponte para arquivos locais.
3. Preencha banco, ambientes e portas.
4. Clique em **Validar** e depois em **Criar ambiente**.

Se a criação parar com erro, o que já foi feito continua no lugar e o log aparece na tela.

### Deixar sempre ligado (opcional)

Abra `Instalar - sempre ligado.bat`. O app passa a iniciar com o Windows em `http://localhost:18150`, com um atalho na
Área de Trabalho. Para desfazer: `CriadorAmbientes.bat remover`.

O guia completo, com cada opção e o que é criado em disco, está no [LEIAME.txt](LEIAME.txt).

## Onde ficam seus dados

| O quê | Onde |
|---|---|
| Pasta das bases e releases | `%APPDATA%\CriadorAmbientes\bases.json` |
| Login do ARTE, criptografado para o seu usuário do Windows | `%APPDATA%\CriadorAmbientes\arte.cred.xml` |
| Arquivos baixados | `%LOCALAPPDATA%\CriadorAmbientes\cache` |

O app só aceita acesso da própria máquina, e cada chamada exige um token.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| "O app precisa do Node.js 22.18 ou mais novo" | Instale ou atualize o Node, feche a janela e abra o `.bat` de novo. |
| A base está no ar, mas aparece parada | Abra pelo `CriadorAmbientes.bat`, que pede administrador. |
| "Login do ARTE nao configurado" | Clique em **Login do ARTE**, no topo de **Minhas bases**. |
| O Windows bloqueia os arquivos do `.zip` | Antes de descompactar: botão direito no `.zip` > Propriedades > Desbloquear. |

## Estrutura

```
app/servidor/   servidor HTTP, rotas, filas e leitura dos erros (TypeScript)
app/web/        a tela (TypeScript, HTML e CSS)
app/ponte.ps1   liga o Node ao PowerShell
app/*.ps1       motor: criação, bases e ARTE
testes/         testes automáticos
.specs/         regras de cada área e mapa do código
```

## Contribuir

Achou um problema ou quer melhorar algo? Veja o [CONTRIBUTING.md](CONTRIBUTING.md).
