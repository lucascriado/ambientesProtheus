# 002 Minhas bases

Um card por `appserver.ini` encontrado na pasta escolhida. Código: `app/bases.ps1`.

## Descoberta (`Descobrir-Bases`)

- `Find-Inis` desce até 6 níveis e pula `protheus_data*`, `apo*`, `system*`, `backup*`, `_*` e afins.
- Só conta se houver `appserver.exe` ao lado do INI e ao menos uma seção com `SourcePath` (cada uma é um ambiente).
- O **id** vem do serviço (`TOTVS-Appserver12-<id>`) ou, sem serviço, da primeira pasta. Id repetido é ignorado.
- INI cujo serviço aponta para outro `appserver.exe` é cópia: ignorado.
- O DBAccess é achado pela porta, preferindo o da mesma raiz, ou pela pasta indicada à mão no card.
- Release: a escolhida no card ou `2410`/`2510`/`2610` no nome ou na pasta. Sem release não dá para atualizar pelo ARTE.
- Modos: `servico`, `console`, `parado`.

## Ações

- Uma por vez, em processo próprio (`iniciaJob`, em `tarefas.ts`), e nunca junto com uma criação.
- O DBAccess dividido só para se nenhuma outra base no ar o usar.
- Atualizar RPO ou binários baixa tudo **antes** de parar; a base volta no modo em que estava, mesmo com erro.
- Backup não para a base. SQL Server: pasta de backup padrão; Postgres: `<raiz>\backups`.
- Base limpa: `<banco>_LIMPA` (`.bak` no SQL Server, banco no Postgres). Restaurar apaga o que veio depois.
- 2610: `SYS_COMPANY` existente e vazia derruba o AppServer ao subir; `Destravar-SysCompany` remove só as vazias.

## Editor de INI

- Só o `appserver.ini` da base e o `dbaccess.ini` ligado a ela.
- Mantém codificação e fim de linha e grava antes uma cópia `.bak_editor_<data>`.
- Recusa gravar se o arquivo mudou no disco desde a abertura (compara o hash).
