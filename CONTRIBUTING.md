# Como contribuir

## Relatar um problema

Abra uma [issue](https://github.com/lucascriado/ambientesProtheus/issues) com:

- o que você fez, o que esperava e o que aconteceu;
- versão do Windows, do Node (`node -v`) e do banco, e a release do Protheus;
- a mensagem da tela ou o trecho do log.

**O repositório é público.** Antes de colar um log, INI ou captura de tela, tire senhas, nomes de clientes, usuários,
servidores e dados da base. Os `erro_*.log` do Protheus trazem o conteúdo das variáveis e das tabelas abertas.

## Preparar o projeto

```
git clone https://github.com/lucascriado/ambientesProtheus.git
cd ambientesProtheus
npm install
npm start
```

O `npm install` só traz o verificador de tipos; o app roda sem ele. Para subir sem abrir o navegador, use
`npm start -- --sem-navegador`. Para mexer em serviços ou ODBC, rode num terminal de administrador.

## Achar o código

Comece pelo [.specs/mapa.md](.specs/mapa.md): ele diz em que arquivo e função fica cada rota, ação e tela.
As regras de cada área estão nas [specs](.specs/README.md).

## Fazer uma mudança

1. Crie um branch a partir da `main`.
2. Para uma funcionalidade nova, escreva antes uma spec curta em `.specs/`. O modelo está no [README das specs](.specs/README.md).
3. Mude o código. Se mudou rota, função citada ou comportamento, atualize o mapa ou a spec junto.
4. Rode as verificações:

   ```
   npm run tipos
   npm test
   ```

5. Teste na tela o que você mudou, de preferência com uma base de teste.
6. Abra um pull request dizendo o que mudou, por quê e como você testou.

Os testes não alteram nenhuma base. Eles precisam do Windows, porque abrem o PowerShell de verdade.

## Regras do código

**TypeScript**

- O Node roda os `.ts` sem compilar, então só vale sintaxe que se apaga: nada de `enum`, `namespace` ou `private` no
  construtor. Use `import type` para tipos e a extensão `.ts` nos imports.
- O app não tem dependências para rodar. Mantenha assim.

**PowerShell**

- Compatível com o PowerShell 5.1: nada de `??`, `?.`, ternário ou `&&`.
- Os `.ps1` são só ASCII, sem acentos.

**Servidor**

- Toda rota `/api` exige o token, e o servidor só escuta na própria máquina.
- Trabalho longo vai para `tarefas.ts`. O que grava o `bases.json` fica na fila `bases`.
- Nunca escreva senhas no log nem nas mensagens da tela.

**Arquivos do Protheus**

- São ANSI (Windows-1252). Ao gravar um INI, mantenha a codificação e o fim de linha.
- No Node, leia com `deAnsi`, e não com o `TextDecoder`.

**Textos**

- Em português, com frases curtas que dizem o que aconteceu e o que fazer.
- Testes e specs usam só dados fictícios.

## Release nova do Protheus

Copie um bloco em `app/arte-releases.json` e ajuste os caminhos. O campo `_leia` do arquivo explica o formato.
