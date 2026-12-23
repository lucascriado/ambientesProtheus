# Specs

Comece por [mapa.md](mapa.md) (onde está cada coisa) e abra só a spec da área que vai mudar.

| Spec | Leia quando for mexer em |
|---|---|
| [001 Visualizador de erros](001-visualizador-de-erros/spec.md) | aba Erros, formato do `fw_error_log` |
| [002 Minhas bases](002-minhas-bases/spec.md) | descoberta, subir/desligar, backup, base limpa, editor de INI |
| [003 Criar ambiente](003-criar-ambiente/spec.md) | aba Nova base, validação, etapas da criação |
| [004 ARTE](004-arte/spec.md) | download, cache, releases, troca de RPO e binários |
| [005 Servidor em Node](005-servidor-node/spec.md) | servidor, ponte com o PowerShell, início e modo sempre ligado |

## Funcionalidade nova

Crie `NNN-nome-curto/spec.md` antes do código, em até uma página: **Problema**, **Comportamento** (o que a pessoa vê),
**Regras** (limites e casos de borda), **Como conferir**, **Fora do escopo**. Acrescente a linha na tabela acima.

Escreva só o que o código não conta sozinho: motivo, regra, armadilha. Cite funções pelo nome, nunca pela linha.
