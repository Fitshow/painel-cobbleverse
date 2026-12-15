# Spike com o servidor real (#31)

Teste feito em 15/12/2026, com o servidor COBBLEVERSE real ligado só para isso, um jogador de teste online e nenhum outro jogador. Foram usados apenas comandos de leitura pelo console do processo (o RCON do servidor está desligado), e o servidor foi desligado com `stop` no fim.

Objetivo: descobrir como preencher as colunas da tabela de jogadores do Início (dimensão, posição/bioma, time Pokémon e ping) e quanto isso custa.

## Resultados

| Dado         | Como                                                    | Funciona?             | Resposta no console                                                    |
| ------------ | ------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------- |
| Dimensão     | `data get entity <jogador> Dimension`                   | Sim                   | `<jogador> has the following entity data: "minecraft:overworld"`       |
| Posição      | `data get entity <jogador> Pos`                         | Sim                   | `<jogador> has the following entity data: [123.4d, 64.0d, -567.8d]`    |
| Ping         | `spark ping --player <jogador>`                         | Sim                   | `Player <jogador> has 0 ms ping.` (0 ms: o jogador estava no mesmo PC) |
| Ping (média) | `spark ping`                                            | Só depois de um tempo | `There is not enough data to show ping averages yet.` logo após entrar |
| Bioma        | `execute as <jogador> at @s if biome ~ ~ ~ <bioma>`     | Não serve             | Nenhuma linha no console, nem "passed" nem "failed"                    |
| Time Pokémon | Arquivo `world/pokemon/playerpartystore/<2>/<uuid>.dat` | Sim, com atraso       | NBT gzip com `Slot0`…`Slot5` e `SlotCount`                             |
| Jogadores    | `list`                                                  | Sim                   | `There are 1 of a max of 20 players online: <jogador>`                 |

### Time Pokémon

O arquivo do time é NBT comprimido (gzip), cerca de 2 KB por jogador. Cada `SlotN` traz, entre outras, as chaves `Species` (`cobblemon:<espécie>`), `Level`, `Shiny`, `Nickname`, `FormId`, `Gender`, `HeldItem`, `MoveSet`, `IVs` e `EVs`. Dá para mostrar a quantidade e um destaque (por exemplo, o de maior nível).

O Cobblemon só grava o arquivo quando o jogador sai e no salvamento automático. Com o jogador online, o arquivo pode estar desatualizado (no teste, a última gravação era de dois dias antes). Não há comando de leitura do Cobblemon que devolva o time pelo console.

### Bioma

O `execute if biome` não manda resposta ao console. A alternativa seria testar bioma por bioma, encadeando `run` em outro comando. Com os biomas dos mods, isso daria centenas de comandos por jogador a cada consulta. **Fica de fora.** A posição e a dimensão já dizem onde o jogador está, e o BlueMap mostra o resto.

## Custo

- **Tick:** 30 leituras de `data get entity` seguidas não mudaram o tempo de tick de forma mensurável. A mediana dos últimos 10 s foi de 11,3 ms antes e 9,7 ms depois, dentro da variação normal.
- **Log:** cada `data get entity` escreve uma linha no `latest.log`. Consultar dimensão e posição a cada 5 s dá 1.440 linhas por hora por jogador; com 10 jogadores, 14.400 linhas por hora. É o custo real.
- **Arquivo do time:** ler cerca de 2 KB por jogador é barato.

## Recomendação

- **Dimensão e posição:** uma única leitura (`data get entity <jogador> Dimension`, depois `Pos`) a cada **30 s**, e não a cada 5 s, só com o servidor iniciado pelo painel. As linhas de resposta ficam fora do console da tela. O log do servidor continua recebendo as linhas, a 1/6 do volume.
- **Ping:** `spark ping --player <jogador>` no mesmo ciclo de 30 s.
- **Time:** ler o NBT do time ao abrir o Início e quando o jogador entra ou sai, só dentro da pasta do servidor e com limite de tamanho. A tela avisa que o time é do último salvamento.
- **Bioma:** fora (ajustar o requisito T1-03).
