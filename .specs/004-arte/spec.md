# 004 ARTE

Repositório de binários da TOTVS (`arte.engpro.totvs.com.br`), por HTTP com login. Código: `app/arte.ps1`, que também
roda sozinho com `-Acao` (`info`, `login`, `trocar-rpo`, `trocar-binarios`).

## Caminhos e cache

- `app/arte-releases.json` diz onde está cada peça. Release nova = copiar um bloco; nada muda no código.
- `*` no nome pega o arquivo de nome mais curto que casar; `{latest,published}` fica com o mais recente.
- `$trocas` (peça → caminho) substitui o caminho da release: é assim que entram `next`, builds e RPO da automação.
- O cache repete a árvore do ARTE. `.meta` guarda tamanho e data; se não baterem, baixa de novo. O zip abre em `<zip>.d`.
- Download vai para `.part` e só é renomeado se o tamanho conferir.

## Troca de RPO e binários

- Dois tempos: `Rpo-Preparar` e `Binarios-Planejar` baixam e comparam com tudo no ar; `Rpo-Aplicar` e
  `Binarios-Aplicar` rodam com os serviços parados.
- Versão escolhida do AppServer (build ou `next`) troca só o AppServer.
- `$LIXO_APP` e `$LIXO_DIRS` listam o que nunca é copiado por cima: INIs, logs, dumps, travas (`.lck`), RPO.
- Cópias anteriores: `.bak` no RPO, `*_bak_binarios` nos binários.
- `rpoPorAmbiente` no JSON dá um RPO próprio a um ambiente pelo nome da seção no INI.

## Armadilhas

- No PowerShell 5.1, `ConvertFrom-Json` devolve o array como um objeto só: `Arte-Listar` o desenrola.
- `arte.ps1` declara `$Acao` e `$Release` no `param`; quem o inclui não pode usar esses nomes.
- O acesso depende da rede TOTVS ou VPN; a espera por resposta é de 30 s e segura só a fila `arte`.
