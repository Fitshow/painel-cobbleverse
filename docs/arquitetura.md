# Arquitetura e convenções

O painel é um app Tauri 2: a interface em React + TypeScript (`src/`) conversa com um backend em Rust (`src-tauri/`) só por comandos e eventos do Tauri. O backend é a única parte que toca arquivos, processos e rede; a interface nunca é tratada como confiável.

```
Interface (React)  ──invoke/listen──▶  Comandos Tauri (Rust)  ──▶  Regras do servidor  ──▶  Pasta do servidor, processo Java, RCON
   src/                                 src-tauri/src/comandos     src-tauri/src/servidor
                                                    │
                                                    └──▶  src-tauri/src/seguranca (caminhos, validação)
```

## Pastas do front (`src/`)

| Pasta              | O que fica                                                                                  | Pode importar                 |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------- |
| `app/`             | Shell do app: rotas, layout, provedores; `useServidor` liga a Topbar e a Sidebar ao backend | Tudo                          |
| `features/<tela>/` | Uma pasta por tela (`inicio`, `console`, `jogadores`…): página, componentes e hooks só dela | `shared/` e a própria feature |
| `shared/ui/`       | Componentes compartilhados (Button, Card, DataTable, Modal…)                                | Só `shared/`                  |
| `shared/api/`      | Cliente tipado do backend e modo simulado                                                   | Só `shared/`                  |
| `shared/styles/`   | Tokens do design system e estilos globais                                                   | —                             |
| `test/`            | Utilitários e dados falsos dos testes (`test/fixtures`)                                     | Tudo                          |

As fronteiras são verificadas pelo ESLint (`eslint/arquitetura.js`, regra `arquitetura/fronteiras`):

- uma feature não importa outra feature nem `app/`;
- `shared/` não importa `features/` nem `app/`.

O que duas telas usam vai para `shared/`. Cada feature expõe o que `app/` precisa por um `index.ts`.

### Rotas (`app/rotas.ts`)

As 10 telas ficam numa lista única (`ROTAS`): caminho, título, descrição, grupo do menu, ícone e o `import()` da feature. Dela saem o roteador (`app/roteador.tsx`), o título da janela e o menu lateral.

- Roteamento por hash (`#/console`), que funciona dentro do Tauri sem servidor de arquivos.
- Cada tela é carregada sob demanda e exporta `Pagina` pelo `index.ts` da sua feature.
- Caminhos fixos, sem parâmetros e sensíveis a maiúsculas; qualquer outro caminho volta para `/`.
- O título vira `<Tela> · Painel COBBLEVERSE` na aba e na janela nativa (permissão `core:window:allow-set-title`).

Tela nova = uma entrada em `ROTAS` e uma pasta em `features/`. O título da tela vem do layout; as ações da tela (botões, busca, interruptores) vão à direita dele com `<AcoesDaTela>` (`shared/ui`), que usa um portal para o encaixe do cabeçalho. Assim o conteúdo começa na mesma altura em todas as telas. Listas longas usam páginas em vez de rolar: `porPagina` na `DataTable`, ou `<Paginacao>` numa lista própria (as setas do teclado também trocam de página).

Todas as telas rodam dentro do `AppLayout` (`app/AppLayout.tsx`): `Sidebar` à esquerda (recolhível, escolha salva em `painel-cobbleverse:menu-recolhido`), barra superior e área de conteúdo. A página nunca rola. Início, Console, Desempenho e Backups usam a classe `tela-compacta`: cabem inteiras na janela (mínimo 1024×680), com medidas menores (tokens `*-compact`), e só as listas e o log rolam por dentro; nas outras telas, se faltar altura, a área de conteúdo rola. F11 entra e sai da tela cheia (`app/useTelaCheia.ts`) pela API do navegador: no Windows o Tauri leva a janela junto, sem permissão nova em `capabilities/`. A `Topbar` (`app/Topbar.tsx`) recebe o estado e os números por props; os botões seguem `BOTOES_POR_ESTADO` (`app/estadoServidor.ts`), Parar e Reiniciar sempre passam por `ConfirmModal`, e o botão de sol/lua troca o tema. Até a Fase 1 ela fica em Desligado, com os botões explicando que o painel ainda não está ligado ao servidor.

### Cliente do backend (`shared/api`)

As telas nunca chamam `invoke` direto: pedem o backend com `obterBackend()` e usam as funções tipadas do contrato `Backend` (`shared/api/contrato.ts`), uma por comando Tauri, mais `ouvir()` para eventos.

| Onde roda                           | Adaptador         | Comportamento                                                     |
| ----------------------------------- | ----------------- | ----------------------------------------------------------------- |
| App Tauri                           | `tauri.ts`        | Chama os comandos Rust; erros viram `ErroApi`                     |
| `npm run dev` no navegador e testes | `simulado/`       | Responde com os dados de exemplo do canvas, sem tocar em arquivos |
| Build de produção fora do app       | `indisponivel.ts` | Toda chamada falha com "Abra o painel pelo aplicativo"            |

O modo simulado só é importado quando `import.meta.env.DEV` é verdadeiro, então o Vite o remove do build de produção. O CI confirma com `npm run verificar:build`. Comando novo no Rust = função nova no contrato, nos três adaptadores e nos testes.

### Estilos e temas

- Cores, espaçamentos, raios, sombras, medidas de layout e tipografia vêm do design system: `src/shared/styles/tokens.json` gera `tokens.css` com `npm run tokens`. O `tokens.css` não é editado à mão; o CI confere que está em dia (`npm run tokens:verificar`).
- Estilos de texto são classes (`display`, `title`, `heading`, `body`, `small`, `caption`, `overline`, `metric`, `console`, `code`) e variáveis `--<estilo>-size` e `--<estilo>-line`.
- Nenhuma cor fixa no código e nenhum `px` no CSS fora de bordas e contornos (1px ou 2px); um teste confere.
- Tema escuro por padrão e claro opcional, por `data-theme` no `<html>`. Use `useTema()` (`shared/tema`); a escolha fica salva e só aceita `dark` ou `light`.
- Fontes Inter e JetBrains Mono vêm empacotadas (`@fontsource`), sem depender de internet.
- Componentes compartilhados ficam em `src/shared/ui` (exportados pelo `index.ts`), com o CSS em `src/shared/styles/componentes.css`. Use `Button`, `Badge` e `Card` em vez de classes soltas; botão desabilitado explica o motivo com `motivoDesabilitado`. O `Card` aceita `descricao`, uma linha abaixo do título dizendo o que o cartão controla.
- Formulários: envolva cada controle (`Input`, `Select`, `Switch`, `Slider`) num `Field`, que liga o rótulo, a dica e o erro (`aria-describedby`, `aria-invalid`) e desabilita com `motivoDesabilitado`. Para números use `CampoNumero`: ele só repassa valores dentro de `min`/`max`/`passo` (o backend valida de novo).
- Listas: use `DataTable` (colunas com `valor`, `ordenavel` e `celula` opcional). Ela ocupa a altura que sobra no card, só o corpo rola e, acima de 200 linhas, desenha só as visíveis. Células são sempre texto: nunca use `dangerouslySetInnerHTML`. Para alternar listas use `Tabs`.
- Ações perigosas passam por `ConfirmModal` (Parar, Kick, Apagar backup) ou `TypedConfirmModal`, que pede o texto exato: CONFIRMAR no Ban, RESTAURAR em Restaurar backup e o nome do mundo em Resetar mundo. `aoConfirmar` pode ser assíncrona: enquanto roda, tudo trava e ela nunca dispara duas vezes. Use `Modal` direto só para conteúdo sem confirmação.
- Ações do backend passam por `useAcao({ executar, sucesso, falha })`: ele controla o carregando, mostra o toast de sucesso ou erro (em português, cortado e sem detalhes internos) e ignora cliques enquanto a ação roda. Para avisos soltos, `useToasts().mostrar(tom, mensagem)`. O `ProvedorToasts` fica no `App`.
- Estados de tela: `LoadingState` enquanto carrega, `ErrorState` (com `aoTentarDeNovo`) quando falha, `EmptyState` quando não há nada e `ServerOffline` nas telas que precisam do servidor ligado. Eles ocupam o espaço do card sem mudar o layout e podem ir nos props `vazio`/`erro` da `DataTable`.
- Números: `KpiCard` (rótulo, valor, unidade, nota e `faixas`, como `FAIXAS_TPS` e `FAIXAS_MSPT`) e `ProgressBar` (`role="progressbar"`, sempre entre 0 e 100%). Os dois aceitam o valor cru do backend: o que não for número vira "—". As faixas ficam em `numeros.ts` para a Topbar e a tela Desempenho usarem as mesmas.
- Ids do jogo (estruturas, biomas, itens): `Autocomplete`, no estilo do chat do Minecraft. Recebe a lista pronta ou uma função assíncrona (buscada no primeiro foco); a regra de busca fica em `sugerir`, que é pura e testável.
- Jogadores aparecem com `PlayerAvatar` (cabeça da skin pelo mc-heads.net, única origem externa liberada na CSP; nome fora da regra do Minecraft, erro ou sem internet mostram a inicial). Para copiar IP, coordenadas ou comandos use `CopyButton`.

## Pastas do back (`src-tauri/src/`)

| Módulo       | O que fica                                                                                      | Depende do Tauri? |
| ------------ | ----------------------------------------------------------------------------------------------- | ----------------- |
| `lib.rs`     | Registro dos comandos (`generate_handler!`), plugins e janela                                   | Sim               |
| `comandos/`  | Um arquivo por tela com os `#[tauri::command]`: só recebem, validam, chamam a regra e respondem | Sim               |
| `servidor/`  | Regras do servidor (propriedades, log, processo, backups…), testáveis em qualquer sistema       | Não               |
| `seguranca/` | Guarda de caminhos, validações de entrada, níveis de ação                                       | Não               |

### Guarda de caminhos (`seguranca::caminho`)

Todo acesso a arquivo do servidor passa por `resolver_dentro(pasta_do_servidor, relativo)`, nunca por `join` direto. Ela recusa caminho vazio, absoluto, com unidade (`C:`, `D:x`), UNC, prefixo `\\?\`, `.` e `..`, nomes reservados do Windows (`CON`, `nul.txt`, `COM1`…), caracteres proibidos (`<>:"|?*`, `%`), caracteres de controle, letras fora do ASCII, nomes terminados em ponto ou espaço, barras repetidas e caminhos acima de 200 caracteres. Depois canoniza a parte que já existe e confere que continua dentro da pasta, o que barra links simbólicos e junctions para fora. Os erros nunca mostram o caminho interno.

### Gravação de arquivos (`servidor::copia`)

Nenhum arquivo do servidor é gravado com `fs::write` direto: use `gravar_com_copia(pasta, relativo, conteudo, agora)`. Ela copia o arquivo atual para `backups/painel/<data-hora UTC>/<caminho relativo>` (`backup_antes_de_alterar`) e grava o novo conteúdo num temporário na mesma pasta, renomeado por cima só no fim (`gravar_atomico`); se algo falhar no meio, o original fica. `limpar_copias_antigas` apaga as cópias com mais de 30 dias (`DIAS_PADRAO`, configurável) e só mexe em pastas com nome de data-hora do painel.

### Pasta portátil (`servidor::pastas`)

Tudo fica ao lado do executável: `servidor/` (arquivos do servidor) e `painel/` (`config.json`, histórico e lista base dos mods). A base é calculada a cada abertura, então a pasta inteira pode mudar de lugar e cada cópia dela é um ambiente separado. O `config.json` guarda relativo à base o que fica dentro dela, e o backend sempre devolve caminhos absolutos. Nenhum caminho do PC fica fixo no código: sem a pasta `servidor`, a configuração vem vazia e os comandos pedem a pasta.

No build de desenvolvimento, `PAINEL_PASTA_BASE` (do ambiente ou do `.env.local`) troca a base. O build de produção ignora essa variável.

### Configuração do painel (`servidor::config` e `comandos::config`)

A configuração (`pastaServidor`, `java`, `xmsMb`, `xmxMb`, `portaRcon` e `versao`) fica em `painel/config.json`, fora do repositório e da pasta do servidor. `obter_config` lê o arquivo; se ele não existir, usa a pasta `servidor` ao lado do executável e um Java 21 baixado pelo app do Modrinth; se estiver corrompido, guarda o estragado como `config.json.corrompido` e usa o padrão; versão antiga é migrada. `salvar_config` valida no Rust (pasta absoluta que existe e não é a raiz do disco, `java.exe` existente, memória de 2 a 16 GB, com 2 GB ≤ Xms ≤ Xmx ≤ RAM do PC − 2 GB (e nunca acima de 16 GB), porta do RCON entre 1024 e 65535) e grava de forma atômica. `testar_config` confere o `.jar` do servidor e roda `java -version` direto, sem shell. `limites_memoria` (V) devolve a RAM do PC e o Xmx aceito (o mesmo cálculo do `salvar_config`), para o controle da tela Configurações não oferecer um valor que seria recusado.

### Tela Configurações (`features/configuracoes`)

As game rules abrem num modal largo, agrupadas por assunto (Jogadores, Criaturas e Pokémon, Dano e Outras), em duas colunas. A tela lê tudo de uma vez (server.properties, game rules, configuração do painel, raids, avisos de spawn e limites da memória); o bloco que não puder ser lido mostra o motivo e os outros continuam editáveis. Números ficam como texto no formulário até salvar, para o erro aparecer no campo, e qualquer campo inválido desabilita "Salvar alterações". Salvar chama só os comandos dos grupos que mudaram (`salvar_propriedades`, `salvar_game_rules`, `salvar_config`, `salvar_raids`, `salvar_avisos_spawn`), cada um com só as chaves alteradas; um grupo que falhar continua pendente no formulário e os outros ficam salvos. Com o servidor ligado, o que só vale depois de reiniciar (o que o `salvar_propriedades` devolve em `precisaReiniciar`, memória, Java, pasta, raids, avisos e game rules sem `reload`) aparece na faixa "N alterações pendentes", com "Reiniciar agora" (pede confirmação e usa o mesmo reinício da Topbar, passado pelo `Outlet` com `shared/servidor`). A faixa continua ao trocar de tela e some quando o servidor desliga.

### Níveis de ação (`seguranca::nivel`)

A tabela `NIVEIS` liga cada comando Tauri a um nível: V (ver), O (operar) ou A (administrar). Todo comando começa com `nivel::exigir("<nome>")?`, e os de nível O e A registram o resultado no histórico; sem login, todo comando da tabela é permitido, e um comando fora dela é recusado. Os testes quebram se um comando do `generate_handler!` ficar sem nível ou sem a chamada a `exigir`, e se um comando destrutivo (parar, kick, ban, restaurar, apagar, resetar, mods, console livre, salvar) não for A. O front lê a tabela com `niveisAcoes()`.

### Processo do servidor (`servidor::processo` e `comandos::servidor`)

O `Gerenciador` guarda um único processo do servidor e a máquina de estados Desligado → Iniciando → Online → Parando → Desligado, mais Travou quando o processo sai sem ter sido parado. A troca de estado acontece sob a mesma trava que guarda o processo, então um clique duplo em Iniciar não abre dois servidores. `iniciar_servidor` não recebe nada do front: lê a configuração salva, valida, acha o `.jar` e inicia o Java direto (`-Xms… -Xmx… -jar <jar> nogui`, sem shell e sem janela de console) na pasta do servidor. Antes, confere se o servidor já roda fora do painel (porta do `server.properties` ocupada ou `session.lock` do mundo travado). Fica Online quando o log mostra `Done (…)`. `parar_servidor` envia `stop` e espera até 60 s; se não parar, a tela oferece `forcar_parada`, que o Rust só executa com `confirmado`. Cada mudança vai para o front no evento `servidor://estado`; `estado_servidor` devolve o estado e o tempo ligado.

### Bandeja (`servidor::bandeja` e `comandos::bandeja`)

O ícone na bandeja do Windows é montado no Rust (`TrayIconBuilder`, feature `tray-icon` do crate `tauri`), então o front não ganha permissão nova em `capabilities/`. O menu tem Abrir o painel, o item do servidor (Iniciar servidor, Parar servidor… ou Parando o servidor…, trocado a cada mudança de estado) e Sair; o clique no ícone abre a janela. Iniciar pela bandeja roda o mesmo caminho do `iniciar_servidor`, com o mesmo registro no histórico, e um erro abre a janela com o aviso (`painel://erro`); Parar abre a janela e a mesma confirmação da barra superior (`painel://parar`). O X da janela nunca fecha direto (`decidir_ao_fechar`): na primeira vez a tela pergunta (`painel://fechar`) se o painel fica na bandeja ou sai e pode guardar a escolha em `painel/preferencias.json` (`escolher_ao_fechar`, O); depois esconde a janela ou segue para a saída. Sair (`decidir_ao_sair`) é imediato com o servidor desligado; com ele ligado pelo painel, a tela pergunta (`painel://sair`) e `sair_do_painel` (A) para o servidor antes (até 60 s; se não parar, o painel continua aberto) ou sai e o deixa ligado, para o painel voltar a acompanhá-lo pelo log e pelo RCON na próxima abertura. Preferências corrompidas ou estranhas voltam a perguntar.

### Agendador (`servidor::agenda` e `comandos::agenda`)

As tarefas (reiniciar, backup, mensagem no chat ou comando) ficam em `painel/agenda.json`, com nome, horário, dias (todos, dias úteis, fim de semana ou dias escolhidos), "avisar 5 e 1 min antes", "pular com jogadores online" e ativa/pausada. Uma thread confere a cada 10 s e roda as que chegaram na hora, inclusive com a janela escondida na bandeja. O horário é o de parede do PC (`chrono::Local`): a tarefa roda quando o relógio local passa do horário dela, e a próxima é contada a partir de quando rodou, então mudança de fuso ou de horário de verão nunca repete uma execução; tarefas perdidas com o painel fechado não rodam atrasadas. Os avisos vão por `say`. Antes de rodar, pula com o servidor desligado e, se pedido, com jogadores online (conta pelo `list`). Reiniciar só roda com o servidor iniciado pelo painel (para com o mesmo `stop` de 60 s e inicia pelo mesmo caminho do `iniciar_servidor`); backup usa o mesmo `backup start` da tela de Backups (comentário `agendado`); mensagem e comando vão pelo processo ou pelo RCON, como o console. `salvar_tarefa` e `apagar_tarefa` são A (uma tarefa pode ser um comando livre ou um reinício) e validam tudo no Rust: nome e mensagem como `TextoLivre`, comando por `Comando::livre`, horário e dias; o arquivo é validado de novo ao ler, então uma tarefa editada à mão com comando inválido é ignorada, e um arquivo corrompido nunca é sobrescrito. Cada execução vai para `painel/agenda-execucoes.jsonl` (`execucoes_agenda`, as últimas 500) e para o histórico de ações como `tarefa_agendada`. A tela Agendamentos mostra as tarefas (pausar e reativar pela chave da tabela), o painel de edição e as últimas execuções. Numa tarefa de comando, o formulário mostra como o comando vai ser enviado (`validar_comando`, a mesma normalização do Rust) antes de salvar.

### Webhook do Discord (`servidor::discord` e `comandos::discord`)

A URL do webhook é um segredo: fica só no Gerenciador de Credenciais do Windows (crate `keyring`, serviço `br.dev.cobbleverse.painel`), nunca em arquivo, log, histórico ou resposta ao front. `definir_webhook_discord` (A) só aceita `https://discord.com/api/webhooks/<id>/<token>` ou `discordapp.com` (sem porta, usuário, consulta, fragmento ou outro caminho) e `null` apaga; `status_discord` (V) diz só se está configurado e quais avisos vão. Os avisos (ligou, desligou, travou, backup concluído, backup falhou), escolhidos em `painel/discord.json` (`salvar_avisos_discord`, A), saem das mudanças de estado do servidor e, os de backup, do log: `[Textile Backup] Done!` vale para todo backup do Textile, manual ou automático, e uma linha de chat, `say` ou `/me` não imita; a falha usa a mesma regra da tela de backups e manda no máximo um aviso a cada 5 minutos, porque um erro costuma vir em várias linhas. O texto de cada aviso pode ser trocado (`salvar_texto_aviso_discord`, A; `null` volta ao padrão): até 300 caracteres e 5 linhas, sem caracteres de controle, `§` ou invisíveis, guardado em `painel/discord-textos.json`; o texto não vai para o histórico. Os avisos vão por uma fila numa thread: no máximo 5 envios por minuto e 20 esperando; um envio que falha é perdido, sem travar a fila. `testar_discord` (O) manda a mensagem de teste na hora e conta no mesmo limite. O envio é um POST HTTPS (crate `ureq`, com o TLS do sistema) com tempo limite de 10 s, sem seguir redirecionamentos, e com `allowed_mentions` vazio, para nenhum texto virar @everyone. Os erros só citam o status HTTP. Avisos de spawn raro não foram feitos: o mod Spawn Notification manda os avisos direto ao chat e não escreve nada no log do servidor.

### Reinício após travamento e notificações (`servidor::vigia` e `comandos::vigia`)

O servidor "travou" quando o processo iniciado pelo painel sai sem `stop` (estado `Travou`). Uma thread do vigia recebe as mudanças de estado por um canal (o `Emissor` roda com o lock do `Gerenciador` preso, então reiniciar dali travaria) e, 10 s depois do travamento, inicia de novo pelo mesmo caminho do `iniciar_servidor`. Cabem até N reinícios automáticos por hora (3 por padrão, de 1 a 10); no travamento seguinte o servidor fica desligado. O reinício automático pode ser desligado. O reinício é cancelado se alguém mexer no servidor durante a espera. Cada tentativa e a desistência vão para o histórico como `reinicio_automatico`. As notificações do Windows saem do Rust (`tauri-plugin-notification`), sem permissão nova para o webview, e avisam:

- que o servidor travou (vai reiniciar, ou desistiu);
- que voltou a ficar online depois de um reinício automático;
- que o reinício nem conseguiu iniciar;
- que um backup do Textile falhou (no máximo um aviso a cada 10 min);
- que o disco do servidor tem menos de 10 GB livres (conferido a cada 10 min; volta a avisar só depois de passar de 12 GB).

O bloco "Se o servidor travar" da tela Agendamentos lê e grava essa escolha em `painel/vigia.json` (`obter_config_vigia`, V; `salvar_config_vigia`, A, que confere a faixa de 1 a 10 no Rust). Um arquivo corrompido ou fora da faixa vale o padrão: ligado, 3 por hora. A mudança vale a partir do próximo travamento.

### Log ao vivo (`servidor::log`, `servidor::log_vivo` e `comandos::log`)

Quando o painel iniciou o servidor, as linhas vêm da saída do processo; senão, uma thread acompanha `logs/latest.log` a cada 250 ms (volta ao começo quando o arquivo é recriado ou fica menor; bytes inválidos em UTF-8 viram `�`). Cada linha passa por `log::classificar`: tira códigos de cor `§x`, sequências ANSI, caracteres de controle e invisíveis, corta em 4096 caracteres e classifica em `info`, `warn`, `error`, `chat`, `entrada`, `saida` ou `spawn`. HTML fica como texto. As últimas 5 mil linhas ficam guardadas (`linhas_recentes`) e vão ao front em lotes a cada 200 ms no evento `log://linhas`.

### Console (`comandos::console` e `servidor::rcon`)

`enviar_comando` (A) recebe o texto do console livre, passa por `Comando::livre` e envia pela entrada do processo quando o painel iniciou o servidor; a resposta são as linhas que o servidor escrever em seguida (até 5 s pela primeira, encerrada após 300 ms de silêncio, um comando por vez). Quando o servidor já rodava fora do painel, usa o RCON em `127.0.0.1` (`enable-rcon`, `rcon.port` e `rcon.password` lidos do `server.properties` só na hora do uso); a resposta é a do pacote com o mesmo id do comando. A senha nunca aparece em erro nem em resposta. Só `Comando` (normalizado ou construído pelos validadores) chega ao processo ou ao RCON. A configuração do RCON na rede Radmin está em [seguranca.md](seguranca.md#rcon-na-rede-radmin).

### Histórico de ações (`servidor::historico` e `comandos::historico`)

Todo comando de nível O ou A chama `registrar("<nome>", &resultado, detalhe)` depois de agir; o teste dos níveis quebra se algum não chamar. A linha vai para `painel/historico.jsonl` (uma linha JSON por ação: `quando`, `acao`, `nivel`, `resultado` `sucesso`/`erro` e `detalhe`), e acima de 5 MB o arquivo vira `historico.1.jsonl`. O detalhe passa por `mascarar` antes de gravar: senhas e tokens (`senha=…`, `rcon.password=…`, `token: …`, `Bearer …`, textos longos com cara de token) e URLs de webhook somem. Comandos de nível V só leem e não entram no histórico. `listar_historico(limite)` devolve as últimas ações, da mais nova para a mais antiga.

### Rede (`servidor::rede` e `comandos::rede`)

`enderecos_rede` (V) devolve o IP da Radmin (faixa 26.0.0.0/8) e o IP da rede local, sem dependência nova: para alguns destinos de teste, um socket UDP "conectado" mostra o endereço de origem que o sistema usaria (nenhum pacote é enviado). A escolha (`rede::escolher`) é testada com listas de adaptadores. A Sidebar mostra `IP:25565` da Radmin.

### Resumo do Início (`servidor::resumo` e `comandos::inicio`)

`resumo_inicio` (V) lê as versões dos arquivos do servidor, sem valor fixo no código: Minecraft pela maior pasta de versão em `versions/` (ou `libraries/net/minecraft/server/`), Fabric em `libraries/net/fabricmc/fabric-loader/` e COBBLEVERSE pelo `modpackVersion` do `config/bcc-common.toml` (ou `versionId` do `modrinth.index.json`); Java pelo `java -version` do Java configurado. Soma a pasta de backups do Textile sem seguir links e pega o backup mais recente da mesma listagem da tela de Backups (`servidor::backups`), com a origem (automático, manual, antes do reset ou ao desligar), tudo pela guarda de caminhos. A memória do processo é o conjunto de trabalho (`K32GetProcessMemoryInfo` no Windows, `VmRSS` nos outros) e o disco vem do `GetDiskFreeSpaceExW` (só no Windows). Os tamanhos vão em bytes para o front formatar.

A tela Início (`features/inicio/useInicio.ts`) lê o resumo ao abrir, quando o servidor muda de estado e quando um backup pedido por ela termina, porque ele roda o `java -version`. Jogadores online, métricas, agenda e histórico são relidos a cada 5 s, e a lista também muda pelo evento `jogadores://mudou`. Fazer backup agora usa `fazer_backup` (`backup start`) pelo `useAcao`, que ignora cliques enquanto a chamada anterior não volta, e fica desabilitado com o servidor fora do Online.

### Catálogo do autocompletar (`servidor::catalogo` e `comandos::catalogo`)

`catalogo(tipo)` (V) devolve os ids de `item`, `bioma` ou `estrutura`. Os do Minecraft vêm de `generated/reports/registries.json` (gerado uma vez, na pasta do servidor, com `java -DbundlerMainClass=net.minecraft.data.Main -jar <jar do servidor> --reports`) e dos `data/minecraft/worldgen/...` dentro do .jar em `versions/`; os dos mods e datapacks, dos nomes das entradas dos .jar e .zip em `mods/` e `<mundo>/datapacks/` (e das pastas de datapack): `data/<ns>/worldgen/biome|structure/<id>.json` e `assets/<ns>/models/item/<id>.json`. Nada é descompactado: só o diretório central do zip é lido, com limite de 1 GB por arquivo, 32 MB de diretório e 200 mil entradas; zip64 e zip quebrado são pulados. Entradas com `..`, barra invertida ou caminho absoluto são ignoradas e todo id passa por `IdJogo::novo`. O catálogo fica em cache e é refeito quando a pasta do servidor ou a pasta `mods` mudam.

### Listas de jogadores (`servidor::listas` e `comandos::jogadores`)

Os jogadores online (`comandos::jogadores_online`, regras em `servidor::jogadores_online`) vêm do log: `joined the game` e `left the game`, com o nome validado por `NomeJogador` (chat, `say` e `/me` não imitam), e `Done (…)` ou `Stopping server` zeram a lista, como o servidor parado ou travado. Ao ligar, ou ao abrir o painel com o servidor já ligado (pelo RCON, se estiver ligado), um `list` acerta quem já estava; enquanto ele não dá certo, tenta de novo a cada 30 s. Com o servidor iniciado pelo painel e alguém online, a cada 30 s uma thread lê a dimensão (`data get entity <jogador> Dimension`) e o ping (`spark ping --player <jogador>`), como o spike #31 recomendou. As respostas ficam fora do console da tela: `Gerenciador::enviar` recebe um filtro (`Esconder`) com as linhas que não vão para o console, e chat nunca entra nele. O time vem do NBT de `<mundo>/pokemon/playerpartystore/<2>/<uuid>.dat` (`servidor::time_pokemon`), lido quando o jogador entra e quando a tela pede a lista. O UUID vem da linha `UUID of player … is …` do login ou do `usercache.json`, e só é usado depois de validado no formato 8-4-4-4-12. A leitura não sai da pasta do mundo, recusa arquivo acima de 256 KB, mais de 1 MB descompactado ou NBT com mais de 32 níveis. O destaque é o Pokémon de maior nível. `bioma` fica sempre vazio. `jogadores_online` (V) devolve a lista, as vagas do último `list` e o pico do dia, e o evento `jogadores://mudou` manda a lista a cada mudança e a cada consulta.

O histórico de sessões (`comandos::sessoes`, regras em `servidor::sessoes`) observa a lista do rastreio: a cada aviso, compara com a anterior e grava quem entrou e quem saiu, com o horário, em `painel/sessoes.json` (gravação atômica; registros com mais de 35 dias saem). Com alguém online, o "visto" vai para o disco no máximo uma vez por minuto; ao abrir o painel, as sessões que ficaram abertas terminam nesse horário, para o tempo com o painel fechado não contar. O passado vem dos logs antigos (`logs/AAAA-MM-DD-N.log.gz` dos últimos 35 dias), importados uma vez numa thread ao abrir o painel: o dia começa no do nome do arquivo e avança quando a hora volta para trás, `Done (…)`, `Stopping server` e o fim do arquivo fecham as sessões, e só entra o que veio antes do registro ao vivo começar (`corte`), para nada contar duas vezes. A leitura só aceita arquivos comuns com o nome do Minecraft dentro de `logs`, até 64 MB compactado, 512 MB descompactado e 16 KB por linha, e os nomes passam por `NomeJogador`. `historico_sessoes` (V) devolve os minutos desta semana (de segunda 00:00, no fuso local) por jogador, no formato `ResumoSessoes` da tela Jogadores, e `sessoes_jogador` (V) as entradas e saídas de um jogador na semana, com o nome validado. Quem está online agora conta até o momento.

`listas_jogadores` (V) lê `whitelist.json`, `ops.json` e `banned-players.json` só para mostrar (arquivo ausente ou vazio dá lista vazia; corrompido dá erro; nomes fora da regra do Minecraft ficam de fora). Toda mudança vai por comando do servidor, para ele ficar em sincronia com os arquivos: `acao_jogador` (A: `whitelist_adicionar`, `whitelist_remover`, `op`, `deop`, `kick`, `ban`, `pardon`) e `definir_whitelist` (A: `whitelist on|off`), com nome validado por `NomeJogador` e motivo por `TextoLivre` (até 200 caracteres), montados pelos construtores de `servidor::comando` e enviados pelo mesmo caminho do console. Com o servidor desligado, `acao_jogador` grava direto nas listas (`servidor::listas_arquivo`, com cópia antes) e `definir_whitelist` troca só a linha `white-list` do `server.properties` (lido até 256 KB, sem seguir link, com cópia antes), que o Minecraft lê ao iniciar.

A tela Jogadores (`features/jogadores/useJogadores.ts`) lê as listas, os jogadores online, os minutos da semana (`historico_sessoes`) e o `white-list` do `server.properties`, e relê tudo depois de cada mudança e quando o servidor muda de estado. A lista online também muda pelo evento `jogadores://mudou`. Quem está na whitelist e não jogou na semana aparece no Histórico com 0 min. Clicar no nome no Histórico abre as sessões da semana (`sessoes_jogador`), por dia.

### Teleportar, dar item e modo de jogo (`servidor::itens` e `comandos::teleporte_itens`)

Cada ação tem uma prévia (V) e o envio (A), que montam o comando pelos mesmos construtores, então o comando enviado é igual ao que o modal mostra. `teleportar` aceita outro jogador ou coordenadas dentro do mundo (x e z até ±30.000.000, y de −64 a 320). `dar_item` só aceita item que está no catálogo de itens (#36) e quantidade de 1 a 2304 (o inventário inteiro); a prévia diz quanto o item empilha (1, 16 ou 64, por regras do nome do id, porque o tamanho da pilha não fica nos arquivos dos mods) e quantos espaços ocupa, avisando quando passa dos 36 espaços. Nomes passam por `NomeJogador`, então seletores como `@a` e `@e` são recusados.

`definir_modo_jogo` (A, #175) é o que os botões A, C, S e E da lista online chamam: manda `gamemode adventure|creative|survival|spectator <jogador>` pelo console, sem prévia. O modo chega do front como `aventura`, `criativo`, `sobrevivencia` ou `espectador`; qualquer outro texto é recusado na leitura do JSON, antes de montar o comando.

### Métricas (`servidor::metricas` e `comandos::metricas`)

Uma thread coleta a cada 5 s, só com o servidor Online e iniciado pelo painel: TPS (últimos 5 s) e MSPT (mediana dos últimos 10 s) pelo `spark tps`, e memória e CPU do processo Java pelo crate `sysinfo`. O `spark tps` vai em modo silencioso (`Gerenciador::enviar(…, silencioso = true)`): as linhas da resposta do Spark não vão para o console, mas as outras linhas que chegam no meio (chat, por exemplo) continuam aparecendo. Saída do Spark em formato inesperado só deixa o valor sem dado. Ficam 24 h em memória (17.280 pontos); `serie_metricas(periodo)` devolve no máximo 720 pontos (1 h a cada 5 s, 6 h com média de 30 s, 24 h com média de 2 min) e os marcadores do período: reinício (o log mostra `Done (…)`), backup concluído e entrada de jogador, vindos do log ao vivo. `metricas_atuais` devolve a última coleta.

### Relatório do Spark (`servidor::spark` e `comandos::spark`)

`gerar_relatorio_spark` (O) só roda com o servidor Online pelo painel e sem outro relatório em andamento: envia `spark profiler start --timeout 30` e deixa o estado em andamento. O link chega pelo log ao vivo (o `LogVivo` aceita vários ouvintes: métricas e Spark). Só conta a linha cuja mensagem é exatamente `https://spark.lucko.me/<código>` (código de 1 a 64 letras e números), com no máximo o prefixo `[⚡]` (ou `[?]`, quando o console perde o acento); linhas de chat (`<Fulano> …`, `[Fulano] …`) nunca contam. Os erros do Spark (sem internet no envio, perfil já em andamento, Spark ausente) viram mensagens em português, e sem resposta em 120 s o relatório vira erro. `estado_relatorio_spark` (V) devolve `ocioso`, `emAndamento`, `pronto` (com o link) ou `erro`; o adaptador do front confere o link de novo antes de a tela usá-lo. `abrir_relatorio_spark` (V) abre no navegador padrão o link do relatório pronto guardado no Rust (o front não passa URL nenhuma), com `explorer.exe`, `open` ou `xdg-open` chamados direto, sem shell; por isso o painel não precisa do plugin opener nem de permissão nova em `capabilities/`.

### Backups (`servidor::backups` e `comandos::backups`)

A pasta de backups é a do Textile Backup: `path` (Textile 3) ou `backupDirectoryPath` (antigos) de `config/textile_backup.json5`, ou `backup` (o padrão do Textile) se a configuração não disser outra; tudo passa pela guarda de caminhos, então uma pasta configurada fora do servidor é recusada. `listar_backups` (V) lê a pasta e as subpastas de um nível (o Textile separa por mundo), sem seguir links e ignorando `painel/` (as cópias de `gravar_com_copia`): data e comentário vêm do nome (`2026.12.10_18-00-00#comentário.zip`, ou `2026-12-10_18.00.00` nos antigos; sem data no nome, vale a modificação), e a origem sai do comentário (sem comentário é automático, `antes_reset` é o backup antes de resetar o mundo, `shutdown` é o que o Textile faz ao desligar, o resto é manual). `espaco_backups` (V) soma a pasta e lê o disco, com o aviso abaixo de 10 GB livres. `fazer_backup` (O) valida o comentário (até 32 letras sem acento, números, espaço, `_` ou `-`), envia `backup start ["comentário"]` (entre aspas, porque o Textile só aceita espaço assim) pelo processo ou pelo RCON e acompanha pelo log até o Textile avisar que terminou (o mesmo reconhecimento dos marcadores das métricas) ou dar erro, inclusive a recusa do comando nos primeiros 10 s; sem resposta em 30 min vira erro, e `estado_backup` (V) devolve a situação. `apagar_backup` (A) só apaga um arquivo com extensão de backup, dentro da pasta de backups e no máximo uma subpasta abaixo, que não seja pasta nem link. `abrir_pasta_backups` (V) abre a pasta no Explorador pelo mesmo `comandos::sistema::abrir` do relatório do Spark. `obter_config_textile` (V) e `salvar_config_textile` (A) leem e gravam quatro valores de `config/textile_backup.json5` (`servidor::textile`): intervalo (`backupInterval`: 1, 2, 3, 4, 5, 6 ou 12 horas, ou um dia), quantos manter (`backupsToKeep`, de 1 a 100), backup ao desligar (`shutdownBackup`) e pular sem jogadores (o contrário de `doBackupsOnEmptyServer`). O que faltar no arquivo vale o padrão do Textile; a gravação troca só esses valores na própria linha, acrescenta antes do `}` final as chaves que faltam e mantém comentários, ordem, quebras de linha e as outras chaves, sempre com `gravar_com_copia`. O Textile só lê a configuração ao iniciar, então a resposta avisa que vale no próximo início.

`restaurar_backup` (A, `servidor::restaurar`) só roda com o servidor desligado, inclusive fora do painel (sem processo do painel, porta do jogo livre e `session.lock` do mundo destravado, o mesmo `ja_rodando` do iniciar), e só para um `.zip` da lista. Usa o crate `zip`, só com descompactação deflate. Antes de tocar em qualquer coisa confere o zip inteiro: nenhum nome absoluto, com `..`, unidade do Windows ou byte nulo (zip slip), nenhum link, no máximo 200 mil arquivos e 64 GB descompactados, nenhum arquivo acima de 1 MiB com taxa de compressão acima de 1000 (zip bomb) e o `level.dat` na raiz ou numa única pasta de cima (que é tirada). Extrai numa pasta nova `<mundo>_restaurando_<data>`, conferindo que nenhum arquivo passa do tamanho declarado e emitindo `backup://restauracao` com o progresso; só então move o mundo atual para `backups/mundos-antigos/antes-de-restaurar/<mundo>_antes_restaurar_<data>` (a pasta é criada se faltar) e põe a pasta nova no lugar. Se a extração falhar (zip corrompido, CRC errado, disco cheio), a pasta nova é apagada e o mundo atual nem foi tocado; se a troca de pastas falhar, o mundo atual volta para o lugar.

### Resetar o mundo (`servidor::resetar` e `comandos::mundo`)

`resetar_mundo` (A) recebe o nome do mundo digitado pela pessoa e só segue se ele for exatamente o `level-name` do `server.properties`, conferido no Rust. Como na restauração, só roda com o servidor desligado (o mesmo `ja_rodando`). Nada é apagado: antes de mexer em qualquer coisa, valida o nome do mundo (guarda de caminhos), a seed nova (de 1 a 64 letras, números, `-` e `_`) e já monta o `server.properties` novo na memória. Depois move o mundo para `backups/mundos-antigos/resetados/<mundo>_antigo_<data>` (no mesmo disco, é só renomear; a pasta é criada se faltar); essa pasta inteira é o backup do mundo anterior, e para voltar basta mover de volta. Os dados do Legendary Monuments (`legendary-monuments-data/`, na raiz do servidor, com o progresso dos santuários por mundo) são copiados para dentro dela como `_legendary-monuments-data/`, sem seguir links e com limite de 10 mil arquivos e 256 MB; o original fica no lugar. Por último grava o `level-seed` (com cópia em `backups/painel/`) se a pessoa escolheu uma seed aleatória (valor vazio) ou digitou uma; "manter" não toca no arquivo. Se a cópia ou a gravação falhar, a cópia é apagada e o mundo volta para o nome original. O servidor gera o mundo novo na próxima vez que liga.

### server.properties (`servidor::propriedades` e `comandos::propriedades`)

`salvar_propriedades` (A) grava só as chaves de `EDITAVEIS`, cada uma com sua validação: `difficulty` e `gamemode` (listas), `pvp` e `enable-command-block` (`true`/`false`), `max-players` (1 a 100), `view-distance` e `simulation-distance` (2 a 32) e `motd` (até 150 caracteres). Qualquer outra chave (como `enable-rcon`, `rcon.password`, `server-port` ou `level-name`) e qualquer valor com quebra de linha ou caractere de controle recusam a gravação inteira. A pasta vem da configuração do painel, não do front. A gravação troca só a linha das chaves que mudaram, mantém comentários, ordem e `\r\n`, acrescenta no fim as que faltam e escreve o valor só com ASCII (`\\`, `\:`, `\=` e `\uXXXX`, que o Minecraft lê de volta), sempre com `gravar_com_copia`. A resposta lista as chaves alteradas e as que só valem depois de reiniciar: com o servidor desligado nenhuma; com ele ligado pelo painel, dificuldade e modo padrão são aplicados na hora (`difficulty`, `defaultgamemode`) e o resto espera o reinício; ligado fora do painel, tudo espera.

### Raids (`servidor::raids` e `comandos::raids`)

`obter_raids` (V) lê a chance de captura dos chefes de raid em `config/cobblemonraiddens/tier_one.json5` … `tier_seven.json5` (uma estrela por arquivo; os que faltarem ficam de fora). O valor é a chave `"catch_rate"`, de 0 a 1, no começo de uma linha (comentários `//` não contam); a tela recebe a porcentagem inteira. `salvar_raids` (A) aceita de 1 a 7 estrelas, sem repetir, com porcentagem de 0 a 100, confere tudo antes de gravar e troca só o número dessa linha (comentários, tabulação e as outras chaves ficam como estão), com cópia em `backups/painel/`. Vale no próximo início do servidor.

### Avisos de spawn (`servidor::avisos_spawn` e `comandos::avisos_spawn`)

`obter_avisos_spawn` (V) devolve as categorias conhecidas do Spawn Notification (`shiny`, `legendary`, `mythical`, `ultra_beast`, `paradox`, `pseudo`, `alpha` e `ultra_rare`), cada uma ligada ou não, e a cor do rótulo. Uma categoria está desligada quando `disabledSituations` do `config/spawn_notification.json` tem `"spawn_notification:<categoria>/*"`. A cor é o código `§0`–`§f` do `message` do rótulo no datapack `Servidor-Avisos-Spawn.zip` (`segment/label/<categoria>.json`, e `segment/alpha.json` para Alfa); o Shiny é um arco-íris fixo e não tem cor editável, e `ultra_rare` não tem rótulo. `salvar_avisos_spawn` (A) só aceita categorias conhecidas, sem repetir, e cor só onde há rótulo. Troca só a lista `disabledSituations` no texto do JSON (a ordem e o formato do resto não mudam, e o resultado é conferido) e, no zip, só o código da cor, copiando as outras entradas sem recompactar; os dois arquivos ganham cópia em `backups/painel/`, e se a gravação do JSON falhar o datapack volta. Vale no próximo início do servidor.

### Game rules (`servidor::regras` e `comandos::regras`)

As game rules ficam no datapack `Servidor-Regras.zip`, na mesma pasta de datapacks da tela de Mods (a da raiz ou a do mundo), num `data/<namespace>/function/regras.mcfunction` com uma linha `gamerule <nome> <valor>` por regra. `listar_game_rules` (V) lê essas linhas. `salvar_game_rules` (A) só aceita regras que já estão no arquivo, com valor do mesmo tipo (`true`/`false` ou número de 0 a 1.000.000); troca só os valores, mantém o resto do arquivo e refaz o zip copiando as outras entradas sem recompactar. Grava com `gravar_com_copia` e, com o servidor ligado, roda `reload`. Zip acima de 16 MB, com mais de 10 mil entradas, sem ou com dois `regras.mcfunction` é recusado.

### Chunky (`servidor::chunky` e `comandos::chunky`)

`chunky_iniciar` (O) valida o raio (1 a 30.000 blocos) e o centro (spawn, jogador online com nome validado ou coordenadas dentro de ±30.000.000) e envia, pelo processo ou pelo RCON, `chunky world minecraft:overworld`, o centro (`chunky spawn`, `execute as <jogador> at <jogador> run chunky center` ou `chunky center <x> <z>`), `chunky radius <raio>` e `chunky start`. `chunky_acao` (O) pausa, continua ou cancela (`chunky cancel` seguido de `chunky confirm`). O progresso vem do log: só linhas cuja mensagem começa com `[Chunky] Task running|finished|paused|cancelled for …` contam (chat nunca), com chunks, porcentagem (0 a 100), velocidade e tempo restante; `estado_chunky` (V) devolve o último.

### BlueMap (`servidor::bluemap` e `comandos::bluemap`)

`status_bluemap` (V) primeiro olha se há um `.jar` com nome começando por `bluemap` em `mods` (só o nome, sem abrir o arquivo). Com o mod desligado, devolve `instalado: false` sem consultar nada nem mandar o comando `bluemap`, que só daria "Unknown command" no console a cada 30 s; a tela explica que é preciso ligar o mod. Ligado, pede `GET /settings.json` em `127.0.0.1:8100` (endereço fixo no Rust; nenhuma URL vem do front), só com a biblioteca padrão, tempo limite de 2 s e resposta cortada em 256 KB, e lista os ids dos mapas (só nomes simples, no máximo 32). A renderização vem da resposta do comando `bluemap` no console, quando o servidor responde (pelo processo ou pelo RCON): "running" é renderizando, "stopped"/"paused" é parado, o resto é desconhecido, com o número de tarefas pendentes se aparecer. Devolve também `http://127.0.0.1:8100` e, com a Radmin ligada, `http://<ip da Radmin>:8100` para os amigos. `abrir_bluemap` (V) abre `http://127.0.0.1:8100` no navegador padrão pelo mesmo `sistema::abrir` dos outros botões; o endereço também é fixo no Rust.

### Localizar (`servidor::localizar` e `comandos::localizar`)

`localizar` (O, registrado no histórico) só aceita um id que exista no catálogo do tipo (bioma ou estrutura, o mesmo do autocompletar) e um jogador com nome validado. Envia `locate biome|structure <id>` a partir do spawn (o console procura do spawn) ou `execute at <jogador> run locate …`, espera até 10 s e lê da resposta as coordenadas (`~` vira sem altura) e a distância, ou "não achou" para `Could not find …`.

### Ledger (`servidor::ledger` e `comandos::ledger`)

`buscar_ledger` (O, registrado no histórico) monta `ledger search` com parâmetros validados: por jogador (`source:<nome>`, nome validado) ou por área (`execute in minecraft:overworld positioned x y z run ledger search range:<raio> …`, coordenadas dentro do mundo e raio de 1 a 100), período `after:<horas>h` de 1 a 720 horas e ações opcionais de uma lista fixa (`block-break`, `block-place`, `item-remove`, `item-insert`, `entity-kill`). A resposta volta como linhas de texto: sem o cabeçalho do log, sem códigos de cor `§`, sem caracteres de controle, no máximo 200 linhas de 300 caracteres. O formato das linhas do Ledger não é interpretado.

### Mods e datapacks (`servidor::mods` e `comandos::mods`)

`listar_pacotes` (V) lista os `.jar` de `mods` e `mods/removidos` e os `.zip` de `datapacks` e `datapacks/removidos` na raiz do servidor (a pasta do mod Global Packs, que o COBBLEVERSE usa) ou, sem essa pasta, de `<mundo>/datapacks` e `<mundo>/datapacks/removidos` (sem subpastas nem links, no máximo 2.000). Dos `.jar` lê o `fabric.mod.json` (zip com limite de 512 MB, 200 mil entradas e 1 MB para o JSON): nome, versão e ambiente, sem caracteres de controle. A origem sai de uma lista base gravada na primeira listagem em `mods-base.json`, ao lado da configuração do painel: o que estava lá é COBBLEVERSE, o resto é do servidor. Os mods que sabidamente não vêm no modpack (`MODS_DO_SERVIDOR`, pelo id: Chunk Loaders, Chunky, Textile Backup, Spark, BlueMap, Ledger, Essential Commands, Spawn Notification e Server Pause) são sempre do servidor, com a indicação de "cliente também" na própria lista. Nos outros mods do servidor, ambiente `*` ou `client` aparece como "cliente também". `alternar_pacote` (A) só roda com o servidor desligado (inclusive fora do painel) e move o arquivo entre as duas pastas, aceitando só nome simples com a extensão do tipo, pela guarda de caminhos, sem sobrescrever. Os desligados ficam numa subpasta `removidos` dentro da própria pasta (`mods/removidos`, `datapacks/removidos`): o Fabric Loader só carrega os `.jar` do primeiro nível de `mods`, e o Minecraft e o Global Packs ignoram uma pasta sem `pack.mcmeta` dentro de `datapacks` (só fica um aviso no log ao ligar).

### Adicionar mod (`servidor::novo_mod` e `adicionar_mod`)

`adicionar_mod` (A) recebe o caminho do `.jar` solto na janela e só aceita caminho absoluto de arquivo comum (link e pasta são recusados), com extensão `.jar` e no máximo 256 MB, lido com limite. Do `.jar` só o `fabric.mod.json` é lido (com os mesmos limites de `servidor::mods`); nada é executado nem extraído. O mod precisa ser Fabric e a dependência `minecraft`, se houver, precisa aceitar o 1.21.1 (`>=`, `<`, `~`, `^`, `x`, `*`, `||` e lista). O nome do arquivo é saneado (só letras, números, `.`, `_`, `-` e `+`, sem caminho e sem ponto no início). Antes de gravar, o comando procura mods com o mesmo id (em `mods` e `mods/removidos`) ou com o mesmo nome de arquivo: com conflito e sem `substituir`, nada é gravado e os conflitos voltam para o painel pedir confirmação; com `substituir`, cada arquivo substituído ganha cópia em `backups/painel/<data>/…` e os de mesmo id saem de `mods` e `mods/removidos`. O `.jar` é gravado de forma atômica e só com o servidor desligado.

### Acesso dos amigos (`servidor::amigos` e `comandos::amigos`)

`acesso_amigos` (V) reaproveita os IPs de `servidor::rede` (Radmin e rede local), testa por TCP (tempo limite de 2 s) só a porta do jogo (`server-port` do `server.properties`, 25565 quando falta ou é 0, devolvida em `portaJogo`) e a 8100 do mapa, e só no IP da Radmin do próprio PC (um IP fora da faixa 26.x não é testado; nenhum IP ou porta vem do front) e monta o meio da mensagem para colar no grupo (`detalhes`), sempre com a pasta do servidor de agora: endereço da Radmin com a porta do jogo, endereço do mapa, versão do COBBLEVERSE (`servidor::resumo::versoes`) e os mods ligados que os jogadores também precisam ter (`clienteTambem` da listagem de mods). Sem a Radmin ligada, a mensagem pede para ligá-la e não mostra o IP da rede local. O título (uma linha, até 80 caracteres) e o recado do fim (opcional, até 500 caracteres e 8 linhas) são do usuário: `salvar_mensagem_amigos` (A) valida e grava em `painel/amigos.json`, e `acesso_amigos` os devolve em `textos`. A tela junta as três partes, então trocar um mod ou a versão do COBBLEVERSE muda a mensagem na próxima leitura sem mexer no que o usuário escreveu.

A tela Rede e Acesso (`features/rede`) mostra os três endereços com Copiar, o resultado do teste das portas com o horário (Testar agora chama `acesso_amigos` de novo) e a mensagem pronta. O bloco do Discord salva o webhook por `definir_webhook_discord`: o campo é de senha, é limpo assim que salva, e depois disso a tela só mostra que há um webhook salvo, com o endereço escondido, porque o backend nunca devolve a URL. Cada aviso tem uma chave e um Editar, que abre um modal com o texto (Voltar ao texto padrão quando ele foi mudado); o Testar e o Remover (com confirmação) usam os outros comandos do Discord. O Editar da mensagem para os amigos abre um modal com o título, o recado e a prévia de como fica. Como as outras telas, ela ocupa a altura da janela: Portas e Mensagem à esquerda, Discord à direita, até o fim.

## Padrão de um comando Tauri

1. **Recebe** tipos simples (`String`, números, structs com `serde`).
2. **Valida** tudo no Rust com `seguranca/` (caminho dentro da pasta do servidor, nome de jogador, id `namespace:caminho`, limites numéricos) e confere o nível da ação (V, O ou A).
3. **Chama** a regra em `servidor/`, que não conhece o Tauri.
4. **Responde** com um tipo `serde` ou com um erro em português, sem caminho interno, pilha ou senha.
5. **Registra** a ação no histórico, com segredos mascarados.

```rust
#[tauri::command]
fn dar_item(jogador: String, item: String, quantidade: u32) -> Result<(), String> {
    nivel::exigir("dar_item")?;                          // A
    let cmd = comando::give(&jogador, &item, quantidade)?; // valida cada parte
    servidor::enviar(&cmd)                                 // nunca format! de texto solto
}
```

Comandos do Minecraft são sempre montados por construtores que só aceitam partes validadas. O console livre passa por `comando::normalizar`.

- `servidor::validacao` cria os tipos que os construtores aceitam: `NomeJogador` (3 a 16 letras ASCII, números e `_`, sem seletores `@a`/`@e`), `IdJogo` (`namespace:caminho` em minúsculas, sem `..`), `TextoLivre` (sem quebras de linha, controle, `§` nem caracteres invisíveis como `\u202e`) e `numero_entre`/`inteiro_de_texto` para limites (NaN é recusado).
- `servidor::comando` tem os construtores (`give`, `tp_para_jogador`, `tp_para_coordenadas`, `kick`, `ban`, `pardon`, `lista` para whitelist e OP, `say`, `locate`), que devolvem um `Comando`. Um `Comando` só sai de um construtor ou de `Comando::livre` (o console livre, via `normalizar`), e tudo termina em `normalizar`.

## Padrão de testes

| Onde                      | Nome                                  | Ferramenta                                        |
| ------------------------- | ------------------------------------- | ------------------------------------------------- |
| Front, ao lado do arquivo | `Componente.test.tsx`, `hook.test.ts` | Vitest + Testing Library                          |
| Rust, no mesmo arquivo    | `#[cfg(test)] mod testes`             | `cargo test` (+ `proptest` para entradas geradas) |

- Cada entrega traz **testes unitários** (renderização, estados vazio/carregando/erro/desligado, interação, papéis e rótulos acessíveis) e **testes de segurança** (entradas maliciosas, nada interpretado como HTML, nenhuma ação sem confirmação).
- Cobertura mínima de 80% no front e no Rust. No Rust, o CI mede com `cargo-llvm-cov` e falha abaixo de 80% das linhas (`npm run rust:cobertura` localmente, com o componente `llvm-tools-preview`).
- Regras que recebem texto de fora ganham testes por propriedade com `proptest` (dentro do `mod testes`, num `mod propriedades`), como os de `servidor::comando`.
- Testes do Rust usam pastas temporárias; nenhum teste toca um servidor de verdade.
- Dados falsos do front ficam em `src/test/fixtures` e são os mesmos do modo simulado.
- Testes de mutação medem a força dos testes: mudam o código de propósito e conferem se algum teste falha. Levam horas, então rodam só nos workflows manuais "Testes de mutação (front)" e "Testes de mutação (Rust)", que publicam o relatório e a lista de mutantes sobreviventes no resumo da execução.
  - Front: Stryker (`stryker.config.mjs`, meta de 70%). Localmente, `npm run test:mutacao`; `MUTACAO_AREA=<área>` roda só uma área.
  - Rust: cargo-mutants (`src-tauri/.cargo/mutants.toml`, meta de 80% em `servidor/` e `seguranca/` e 70% no resto). Ele precisa de `--in-place`, porque os testes leem `seguranca/entradas-maliciosas.json`, fora de `src-tauri`. Por isso, localmente, rode numa worktree separada, nunca na pasta em que você trabalha: `git worktree add ../mutantes`, e dentro de `../mutantes/src-tauri`, `cargo mutants --in-place -f src/seguranca/caminho.rs`.

## Regras de segurança de todo código

| Regra                                                                                                                                     | Requisito      |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Todo comando Tauri valida a entrada no Rust; o front não é confiável                                                                      | RNF-09         |
| Arquivos só dentro da pasta do servidor, pela guarda de caminhos (sem `..`, caminho absoluto, UNC ou link para fora)                      | RNF-10         |
| Comandos normalizados ou montados por construtores; nomes de jogador com 3 a 16 caracteres (letras, números e _), sem seletores `@a`/`@e` | RNF-11         |
| Texto vindo do servidor (log, chat, nomes, MOTD) sempre como texto; `dangerouslySetInnerHTML` proibido                                    | RNF-12         |
| Permissões mínimas do Tauri e CSP restrita; permissão nova justificada no PR                                                              | RNF-13         |
| `Object.prototype` congelado por `congelarPrototipos` em `main.tsx`, depois dos imports (o `freezePrototype` do Tauri quebra o recharts)  | RNF-13         |
| Nenhum segredo no repositório; senha do RCON e webhook nunca em tela, log ou histórico                                                    | RNF-04, RNF-14 |
| PR só entra com CI, CodeQL e auditorias verdes                                                                                            | RNF-15         |

## Fluxo de trabalho

- Uma branch por issue, com o número: `feat/5-tokens`, `fix/22-log-rotacao`, `docs/3-arquitetura`.
- Commits em Conventional Commits (`tipo(escopo): descrição`).
- PR com `Closes #<número>` na descrição, para a issue fechar e o cartão ir para Done no quadro.
- Merge com **Squash and merge** depois do CI, do CodeQL e da revisão.
