# 001 Visualizador de erros

## Problema

Quando uma rotina quebra, o SmartClient mostra só o resumo ("Alias does not exist: VSR") e o nome de um arquivo em
`\fw_error_log\`. Para saber fonte e linha é preciso achar a pasta no servidor e abrir um log que pode ter 500 KB.

## Comportamento

- Aba **Erros** na lateral, com a contagem dos erros que chegaram desde a última visita à aba.
- À esquerda, os erros do mais novo para o mais antigo: mensagem, função, fonte, linha, data. Filtro por texto e por base.
- À direita, o erro escolhido:
  - mensagem completa e, em destaque, o primeiro fonte `U_` da pilha com a linha;
  - uma pista do que a mensagem costuma significar, quando ela é conhecida;
  - pilha de chamadas, do erro para fora;
  - variáveis por função, tabelas abertas, públicas e ambiente, recolhidos, com busca em todos;
  - copiar resumo, abrir o log, abrir a pasta.
- Erro novo aparece sozinho (consulta a cada 5 s) e avisa em qualquer aba.

## Regras

- A pasta é `<RootPath>\fw_error_log`, com o `RootPath` de cada ambiente do `appserver.ini`. Pasta repetida conta uma vez.
- Somente leitura: o app não altera nem apaga logs. O arquivo é aberto sem bloquear o AppServer.
- Só abre `erro_*.log` dentro dessas pastas.
- A lista mostra os 200 mais recentes, informa o total e lê só o início de cada arquivo (16 KB).
- Linha acima de 4000 caracteres é cortada e diz quanto faltou; o conteúdo inteiro está em "Abrir o log".
- `ERRORDIALOG`/`ERRORDLG` são da própria janela de erro e ficam por último.

### Formato do log (ANSI 1252)

```
THREAD ERROR ([thread], usuario, maquina)   dd/mm/aaaa hh:mm:ss
<mensagem> on <FUNCAO>(<FONTE>) <data de compilacao> line : <n>     (o " on" pode vir na linha seguinte)
[TOTVS <chave>: <valor>]
Called from <FUNCAO>(<FONTE>) <data de compilacao> line : <n>       (nem sempre existe)
Publicas
STACK <FUNCAO>(<FONTE>) <data de compilacao>                        (Param / Local de cada funcao)
Files                                                               (tabelas abertas)
```

Se a mensagem fugir do padrão, ela aparece inteira, sem fonte e linha.

## Como conferir

- `npm test` passa (`testes/erros.test.ts`).
- Um log com esse erro mostra "Alias does not exist: VSR", `MEUFONTE.PRW`, linha 15.

## Fora do escopo

`console.log`, `error.log` antigo de `\system\`, dumps do AppServer, abrir o fonte no VS Code, apagar logs.
