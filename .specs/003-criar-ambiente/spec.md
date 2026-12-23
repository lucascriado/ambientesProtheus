# 003 Criar ambiente

Aba **Nova base**: seis passos, `Validar` e depois `Criar-Ambiente`. Código: `app/motor.ps1`.

## Validação (`Validar`)

Roda no botão e de novo em `/api/criar`. Separa `erros` (impedem) de `avisos`. Impedem, entre outros:

- nome fora de `^[A-Za-z][A-Za-z0-9_]{1,29}$` ou pasta de destino não vazia;
- serviço já existente; porta repetida, em uso ou declarada em outro INI ou no `servers.json` do TDS;
- banco sem conexão, ou que já existe (a não ser no modo "existente");
- item do ARTE não encontrado, binário local ausente ou falta de driver ODBC 64 bits.

## Etapas (`Rodar '<id>'` em `Criar-Ambiente`)

`download`, `pastas`, `banco`, `odbc`, `dbaccess`, `monitor`, `appserver`, `servicos`, `vscode`, `iniciar`, `ficha`

- Os nomes da tela estão em `ETAPAS`, no `tarefas.ts`: etapa nova entra nos dois (há teste).
- Erro numa etapa pula as seguintes. **Não há rollback**: o que foi feito fica no lugar.
- Mais de um ambiente: cada um tem `protheus_data_<nome>`; com um só, `protheus_data`.
- SQL Server novo usa `Latin1_General_BIN`; Postgres usa `WIN1252` com locale `C`.

O resultado em disco está descrito em `LEIAME.txt`, "O QUE E CRIADO".
