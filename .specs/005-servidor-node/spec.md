# 005 Servidor em Node + TypeScript

## Por quê

O servidor era um `HttpListener` em PowerShell que atendia um pedido por vez: uma consulta ao ARTE ou um teste de banco
travava a tela inteira. A página era um script único de 72 KB.

## Decisões

- **O motor continua em PowerShell.** Serviços, ODBC, DPAPI e janelas do Windows já funcionavam; reescrever só traria risco.
- **Sem build e sem dependências.** O Node tira os tipos ao rodar, e `http.ts` faz o mesmo para o navegador.
  Exige Node 22.18 ou mais novo; o `.bat` confere e explica como instalar.
- **Filas separadas** para ARTE, janelas, máquina e bases. Dentro de cada fila, um pedido por vez.
- **Processo de reserva** para tarefas, porque abrir um PowerShell pode levar segundos. Cada tarefa usa um processo novo.
- Mensagens entre Node e PowerShell vão em base64, para não depender da codificação do console.

## Regras

- Rotas e formato das respostas são os mesmos da versão em PowerShell.
- Porta 18150 no modo `--fixo`; nos outros casos, a primeira livre a partir da 18151.
- Fechar a janela encerra o app e os PowerShell que ele abriu, inclusive uma tarefa em andamento.
- `inicializacao.ps1 -Instalar` encerra a versão antiga antes de ligar a nova.

## Como conferir

`npm run tipos` e `npm test`. No modo normal, `/api/sair` encerra; no `--fixo`, é ignorado.
