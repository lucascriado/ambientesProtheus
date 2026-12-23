# Mapa do projeto

`navegador (app/web/*.ts) → servidor Node (app/servidor/*.ts) → ponte.ps1 → motor / bases / arte (.ps1)`

| `app/servidor/` | O que faz |
|---|---|
| `principal.ts` | Início: porta, token, navegador, modo `--fixo` |
| `http.ts` | Host, token, página e arquivos de `web/` (tira os tipos dos `.ts` na hora) |
| `rotas.ts` | Tabela `ROTAS`: cada rota e a fila que a atende |
| `ponte.ts` | Processos do PowerShell: filas `bases`, `maquina`, `arte`, `janela` e o processo de reserva para tarefas |
| `tarefas.ts` | Ação em base e criação de ambiente: andamento e log |
| `erros.ts` | Leitura dos `erro_*.log` (não passa pelo PowerShell, a não ser para achar as bases) |
| `atualizacao.ts` | Verifica e aplica atualizações do próprio app via Git (com fallback para API do GitHub) |

`app/ponte.ps1` recebe a operação (o `switch` de `Ponte-Executar`) e chama o motor. `motor.ps1` inclui `arte.ps1`.

Rota nova: linha em `ROTAS`, operação de mesmo nome em `Ponte-Executar` e linha na tabela abaixo.

## Rotas

| Rota | Função | Arquivo |
|---|---|---|
| `/api/detectar` | `Detectar` | motor |
| `/api/escolher` | `Escolher` (janela de pasta/arquivo) | ponte.ps1 |
| `/api/binarios` | `Inspecionar-Binarios` | motor |
| `/api/testar-banco` | `Testar-Banco` | motor |
| `/api/validar` | `Validar` | motor |
| `/api/criar` | `Validar`, `iniciaCriacao` → `Criar-Ambiente` | tarefas.ts, motor |
| `/api/progresso` | `progresso` | tarefas.ts |
| `/api/arte/estado` | `Arte-TemLogin`, `Arte-Releases` | arte |
| `/api/arte/info` | `Arte-Info` | arte |
| `/api/arte/next` | `Arte-VersoesNext` | arte |
| `/api/arte/rpos` | `Arte-RposAutomacao` | arte |
| `/api/arte/login` | abre `arte-login.ps1` | arte-login |
| `/api/bases/estado` | `Bases-Config`, `Descobrir-Bases` | bases |
| `/api/bases/versoes` | `Arte-VersoesAppServer`, `Versao-AppServer` | arte |
| `/api/bases/pasta` | `Bases-Salvar` | bases |
| `/api/bases/release` | `Bases-Salvar` | bases |
| `/api/bases/dbaccess` | `Bases-Salvar` | bases |
| `/api/bases/acao` | `iniciaJob` → `Executar-Acao-Base` | tarefas.ts, bases |
| `/api/bases/log` | `logJob` | tarefas.ts |
| `/api/bases/ini/ler` | `Ini-Ler` | bases |
| `/api/bases/ini/backup` | `Ini-LerBackup` | bases |
| `/api/bases/ini/gravar` | `Ini-Gravar` | bases |
| `/api/erros` | `lista` | erros.ts |
| `/api/erros/ler` | `le` | erros.ts |
| `/api/atualizacao` | `verificar` | atualizacao.ts |
| `/api/atualizacao/aplicar` | `aplicar` | atualizacao.ts |
| `/api/webagent/lista` | `WebAgent-Lista`, `Navegadores` | bases |
| `/api/webagent/adicionar` | `WebAgent-Adicionar` | bases |
| `/api/webagent/remover` | `WebAgent-Remover` | bases |
| `/api/webagent/abrir` | `WebAgent-Abrir` | bases |
| `/api/abrir` | Explorer ou navegador | ponte.ps1 |
| `/api/sair` | encerra (menos no modo `--fixo`) | http.ts |

## Ações das bases (`Executar-Acao-Base`)

`subir-servico`, `subir-console` → `Base-Subir` · `desligar` → `Base-Desligar` · `reiniciar` → `Base-Reiniciar` ·
`rpo` → `Base-Rpo` · `binarios` → `Base-Binarios` · `gravar-limpa`, `restaurar-limpa` → `Base-Limpa` ·
`backup` → `Base-Backup` · `ini-rest` → `Base-Ini-Rest`

Ação nova entra em três lugares: `TITULOS` (tarefas.ts), `Executar-Acao-Base` (bases.ps1) e `ACOES` (web/bases.ts).

## Página (`app/web/`)

- `index.html`: `#abaBases`, `#abaNova` (seções `data-passo` 0 a 5), `#abaErros` e os diálogos `#dlgBin`, `#dlgRpo`, `#dlgWa`, `#dlgIni`.
- `principal.ts`: tema, abas (`ABAS`, `aba`) e carga inicial.
- `comum.ts`: `$`, `$$`, `esc`, `api`, `store`, `toast` e ícones (`IC`). `estado.ts`: o que vários arquivos alteram (`E`) e o tipo `Base`.
- `bases.ts`: cards e ações (`carregaBases`, `cardBase`, `ACOES`). `job.ts`: log da ação em curso. `dialogos.ts`: origem do RPO e dos binários.
- `abrir.ts`: abrir programas, parâmetros do WebApp, web-agent. `ini.ts`: editor de INI.
- `nova.ts`: os seis passos e a criação (`config`, `progresso`). `erros.ts`: aba Erros; textos de ajuda em `PISTAS`. `splash.ts`: abertura.
- `estilo.css`: cores em `:root` (escuro) e `[data-theme="light"]`. O bloco "visual 2.0" sobrepõe regras do começo.

Aba nova: botão e `<div>` no HTML, entrada em `ABAS` e em `aba()` no `principal.ts`.

## Utilitários que já existem

INI: `Ler-Ini`, `Valor`, `Secao`, `Find-Inis` · processo: `Invoke-Exe`, `Q` · portas: `Porta-Aberta`, `Esperar-Porta` ·
banco: `Sql`, `Pg`, `Odbc-Conexao`, `Odbc-Exec` · caminho: `Mesma-Pasta` · serviço: `Parar-Servico`, `Subir-Servico`

## Onde ficam os dados

| O quê | Onde |
|---|---|
| Pasta das bases, releases, DBAccess, web-agents | `%APPDATA%\CriadorAmbientes\bases.json` |
| Login do ARTE (DPAPI) | `%APPDATA%\CriadorAmbientes\arte.cred.xml` |
| Cache de downloads | `%LOCALAPPDATA%\CriadorAmbientes\cache` |
| Preferências da tela | `localStorage`, pelo `store` do `comum.ts` |
| Endereço da última execução | `%TEMP%\criador_ambientes_url.txt` |
