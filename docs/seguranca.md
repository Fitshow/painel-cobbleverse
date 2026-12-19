# Modelo de ameaças do painel

O painel roda no PC do servidor, sem login: quem está no PC é admin. Ele inicia e para o servidor, manda comandos ao console e grava arquivos da pasta do servidor (configs, datapacks, mods, backups). O servidor fica aberto aos amigos pela rede Radmin. Este documento mapeia o que proteger, por onde entram dados e quem pode tentar abusar, antes de o backend existir.

Revisar a cada fase e na revisão de segurança da v1.0 (#77).

## Ativos

| Ativo                                               | Onde fica                                   | Por que importa                                                                              |
| --------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Mundo (`world/` e dimensões)                        | Pasta do servidor                           | Meses de jogo; perder ou corromper é o pior caso                                             |
| Backups (`backups/`)                                | Pasta do servidor                           | Única volta atrás depois de um erro ou de um ataque                                          |
| Configs (`server.properties`, `config/`, datapacks) | Pasta do servidor                           | Mudar errado quebra o servidor ou abre acesso (ex.: `online-mode`, `enable-rcon`)            |
| Senha do RCON                                       | Só no `server.properties` (RNF-04)          | Com ela, qualquer um na rede manda comandos como admin                                       |
| URL do webhook do Discord                           | Gerenciador de Credenciais do Windows (#72) | Quem tem a URL posta em nome do servidor                                                     |
| Lista de OPs, whitelist e banidos                   | Pasta do servidor                           | Define quem entra e quem manda no jogo                                                       |
| O próprio PC                                        | —                                           | O painel roda com o usuário do Windows; um comando executado por engano roda com esse acesso |

## Entradas (por onde chegam dados)

| Entrada                                                                  | Quem controla                                             | Confiança                                                            |
| ------------------------------------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------- |
| Telas do painel (campos, cliques)                                        | Quem está no PC                                           | Média: erro humano e ataques que chegam pela própria interface (XSS) |
| Comandos Tauri (`invoke`)                                                | O front                                                   | Nenhuma: o Rust valida tudo de novo (RNF-09)                         |
| Log do servidor (`latest.log`, `logs/*.log.gz`, saída do processo)       | Mods e **qualquer jogador** (chat, nomes, placas, livros) | Nenhuma                                                              |
| Respostas do RCON                                                        | Servidor e mods                                           | Nenhuma                                                              |
| Arquivos de mods (`.jar`) e de backups (`.zip`)                          | Quem baixou ou arrastou o arquivo                         | Nenhuma                                                              |
| `server.properties` e configs                                            | Usuário, mods, outros programas                           | Baixa: podem ter sido editados à mão                                 |
| Arquivos do mundo (time Pokémon em NBT, `usercache.json`)                | Servidor, mods e quem mexer na pasta                      | Nenhuma: UUID validado, só dentro do mundo, com limite de tamanho    |
| Respostas de rede (mc-heads.net, teste de porta, Discord, API da Mojang) | Terceiros                                                 | Nenhuma                                                              |

## Atacantes plausíveis

1. **Jogador mal-intencionado no chat:** escreve no chat, renomeia itens ou usa um nome estranho para que o texto vire HTML, comando ou caminho dentro do painel.
2. **Arquivo adulterado:** um `.jar` com código malicioso ou um `.zip` de backup montado para escrever fora da pasta (zip slip) ou estourar o disco (zip bomb).
3. **Alguém na rede Radmin:** tenta falar direto com o RCON ou com outras portas do PC.
4. **Outro programa no PC:** lê a senha do RCON ou a URL do webhook dos arquivos, ou altera configs enquanto o painel roda.
5. **Erro do próprio admin:** clique errado em ação destrutiva. Não é ataque, mas tem o mesmo efeito.

Fora do escopo da v1: quem já tem acesso físico ou de administrador ao PC, e o próprio servidor de Minecraft ou os mods terem falhas de segurança.

## Fronteiras de confiança

```
 Jogadores ──(Radmin)──▶ Servidor Minecraft ──(log, RCON, arquivos)──▶ Backend Rust ──(invoke)──▶ Front React
                                ▲                                         │
                                └──────── stdin / RCON (comandos) ◀───────┘
```

Toda seta que entra no backend é não confiável. O front também não é: o Rust valida cada `#[tauri::command]` como se a chamada viesse de fora.

## Riscos e mitigações

| ID  | Risco                                                                                                                                                     | Mitigação                                                                                                                                                                                   | Requisito      | Issues                  | Testes previstos                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| R1  | **Injeção de comando no console**: quebra de linha ou caractere de controle num campo vira um segundo comando (`say oi\nop Intruso`)                      | Todo comando passa por `servidor::comando::normalizar`; comandos montados por construtores tipados, nunca por concatenação; nomes e ids validados antes de entrar no comando                | RNF-11         | #21, #27, #38, #40, #41 | Lista `comandos`, `nomesJogador` e `idsJogo`; testes por propriedade (#19): nenhuma saída de `normalizar` contém `\n` ou `\r` |
| R2  | **Execução por shell**: iniciar o Java via `cmd /c` ou `.bat` deixa caracteres especiais (`&`, a barra vertical) virarem comandos do Windows              | Iniciar o `java` direto com `std::process::Command` e argumentos separados; caminho do Java e memória validados; nada de shell                                                              | RNF-09         | #23, #25                | Argumentos com `&`, barra vertical e aspas chegam literais; caminho do Java fora da regra é recusado                          |
| R3  | **Path traversal**: um nome de arquivo vindo da tela ou de um arquivo sai da pasta do servidor (`../`, `C:\`, `\\servidor\`, nomes reservados como `CON`) | Guarda de caminhos única: nomes fixos ou caminhos canonizados que precisam continuar dentro da pasta do servidor; recusa nomes reservados do Windows, fluxos alternativos (`:`) e `\0`      | RNF-10         | #20, #22, #55, #56, #65 | Lista `caminhos`; teste com link simbólico apontando para fora                                                                |
| R4  | **Zip slip**: uma entrada do zip (`../evil.jar`) é extraída fora da pasta ao restaurar backup                                                             | Cada entrada passa pela guarda de caminhos relativa à pasta de destino antes de extrair; restauração em pasta temporária e troca só no fim                                                  | RNF-10         | #52                     | Lista `entradasZip`; zip de teste com entrada absoluta e com `..`                                                             |
| R5  | **Zip bomb**: um backup pequeno que descompacta para centenas de GB e lota o disco                                                                        | Limite de tamanho total e de razão de compressão; checagem de espaço livre antes de restaurar; interrompe ao passar do limite                                                               | RNF-10, RNF-02 | #51, #52                | Zip sintético de alta compressão é recusado sem encher o disco                                                                |
| R6  | **XSS pelo log, chat, nomes ou MOTD**: texto do servidor vira HTML e executa no painel, que tem acesso ao backend                                         | Texto do servidor sempre como texto (React escapa); proibido `dangerouslySetInnerHTML`; cores do Minecraft (`§`) e ANSI viram classes, não HTML; CSP sem `unsafe-inline` em scripts         | RNF-12, RNF-13 | #26, #32, #37, #43      | Lista `textoServidor` renderizada em cada tela não cria elementos                                                             |
| R7  | **RCON exposto na rede**: a porta do RCON aberta na Radmin deixa qualquer um mandar comandos                                                              | Preferir stdin do processo; RCON só em `127.0.0.1` quando usado; senha nunca aparece na tela nem no log; o teste de portas avisa se o RCON estiver acessível de fora                        | RNF-04         | #27, #55, #71           | Log e respostas do painel nunca contêm a senha; aviso quando `rcon.port` responde fora do localhost                           |
| R8  | **Vazamento do webhook do Discord**: a URL vai parar no Git, no log ou na tela                                                                            | Guardada fora do repositório, mascarada na tela, nunca escrita no log; só URLs `https://discord.com/api/webhooks/...`                                                                       | RNF-14, RNF-04 | #72                     | Lista `urlsWebhook`; log do envio não contém o token                                                                          |
| R9  | **Mod `.jar` malicioso** adicionado arrastando o arquivo                                                                                                  | O painel não executa o `.jar`; mostra nome, tamanho e hash SHA-256 e pede confirmação; só copia se o SHA-256 confirmado for o do arquivo lido na hora; cópia antes de mexer na pasta `mods` | RNF-05         | #22, #66, #77           | Arquivo que não é zip/jar é recusado; nome com caminho é recusado; arquivo trocado depois da conferência não é copiado        |
| R10 | **Outro programa no PC** lê a senha ou altera configs enquanto o painel roda                                                                              | Fora do alcance total do painel; ele minimiza o que guarda (senha só no `server.properties`), relê o arquivo na hora de gravar, aplica só os campos que o painel controla e guarda cópia    | RNF-04, RNF-05 | #22, #23, #55, #77      | Gravação muda só a linha alterada; cópia em `backups/painel` (risco aceito: ver "Revisão da v1.0")                            |
| R11 | **Ação destrutiva sem querer** (parar, banir, restaurar, resetar mundo)                                                                                   | `ConfirmModal` e `TypedConfirmModal` (CONFIRMAR, RESTAURAR, nome do mundo); a ação nunca dispara duas vezes                                                                                 | RNF-01, RNF-05 | #10, #17, #45, #52, #63 | Ação só depois da confirmação; Enter e clique duplo não disparam                                                              |
| R12 | **Unicode enganoso**: caracteres de direção (`\u202e`) ou letras de largura total disfarçam nomes e comandos                                              | Nomes de jogador aceitam só ASCII; comandos recusam caracteres de controle e de formatação; o log mostra esses caracteres de forma visível                                                  | RNF-11, RNF-12 | #21, #26                | Itens com `\u202e` e `Ｆ` nas listas `nomesJogador` e `textoServidor`                                                         |
| R13 | **Negação de serviço pelo log**: milhões de linhas ou linhas gigantes travam o painel                                                                     | Leitura incremental do log, limite de tamanho por linha e de linhas guardadas; tabela virtualizada                                                                                          | RNF-02         | #26, #37                | Linha de 1 MB e 100 mil linhas sem travar                                                                                     |
| R14 | **Permissões e CSP ampliadas** sem perceber                                                                                                               | Capabilities mínimas; CSP só com o app e `mc-heads.net`; teste falha se a CSP mudar                                                                                                         | RNF-13         | #15, #77                | `scripts/csp.test.ts`                                                                                                         |
| R15 | **Dependência vulnerável**                                                                                                                                | `npm audit`, `cargo audit`, Dependabot, CodeQL e Clippy sem avisos em todo PR                                                                                                               | RNF-15         | #19                     | CI bloqueia o merge                                                                                                           |
| R16 | **Segredo no repositório**                                                                                                                                | Só `.env.example` versionado; secret scanning e push protection ligados no GitHub                                                                                                           | RNF-14         | #77                     | Push protection do GitHub                                                                                                     |

## RCON na rede Radmin

O painel prefere mandar comandos pela entrada do processo; o RCON só é usado quando o servidor já rodava fora do painel, e o cliente só conecta em `127.0.0.1`. Se o RCON estiver ligado no `server.properties`:

1. Use uma senha forte e só para isso. Para gerar uma no PowerShell:

   ```powershell
   -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
   ```

   e grave em `rcon.password=` (o painel lê a senha só na hora de usar e nunca a mostra, registra ou devolve).

2. Bloqueie a porta do RCON para outras máquinas (inclusive a rede Radmin) no Firewall do Windows, num PowerShell como administrador:

   ```powershell
   New-NetFirewallRule -DisplayName "Bloquear RCON Minecraft" -Direction Inbound -Protocol TCP -LocalPort 25575 -RemoteAddress Any -Action Block
   ```

   O painel continua conectando, porque a conexão sai do próprio PC (`127.0.0.1`). Se trocar `rcon.port`, troque a porta na regra.

## Entradas maliciosas compartilhadas

A lista fica em [`seguranca/entradas-maliciosas.json`](../seguranca/entradas-maliciosas.json) e é usada pelos testes do front ([`src/test/maliciosas.ts`](../src/test/maliciosas.ts)) e do Rust (`src-tauri/src/servidor/maliciosas.rs`). Cada lista diz o que precisa acontecer com **todos** os itens:

| Lista           | Usada por | O que todo item precisa provocar   |
| --------------- | --------- | ---------------------------------- |
| `comandos`      | R1        | Recusa em `normalizar`             |
| `nomesJogador`  | R1, R12   | Recusa na regra do Minecraft       |
| `idsJogo`       | R1        | Recusa no formato `namespace:nome` |
| `caminhos`      | R3        | Recusa na guarda de caminhos       |
| `entradasZip`   | R4        | Nada extraído fora do destino      |
| `textoServidor` | R6, R12   | Exibição só como texto             |
| `numeros`       | R1        | Recusa ou exibição como —          |
| `urlsWebhook`   | R8        | Recusa na validação do webhook     |

Ao achar uma entrada nova que quebre algo, ela entra na lista certa junto com a correção, para nunca voltar.

## Riscos aceitos na v1

- Sem login: qualquer pessoa sentada no PC tem acesso total (os níveis V, O e A já ficam prontos para o login futuro, #24).
- Mods instalados podem fazer qualquer coisa no servidor; o painel só ajuda a ver o que está instalado.
- O painel não protege contra quem já controla o Windows com administrador.
- **R10, mudança externa durante a edição:** o painel não recusa a gravação quando outro programa mudou o arquivo depois da leitura. Na hora de gravar ele relê o arquivo e aplica só os campos que controla. Assim, uma edição externa em outra chave não se perde, e a versão anterior fica em `backups/painel`. A exceção é o Textile Backup: os 4 campos que o painel controla voltam todos ao que está na tela. Implementar a recusa exigiria guardar a versão lida em todas as telas, um custo alto para um caso raro no PC do servidor.
- **CSP com `style-src 'unsafe-inline'`:** usado pelos estilos inline do React (larguras de gráficos e barras). Scripts continuam só do próprio app (`default-src 'self'`, sem `unsafe-inline` nem `unsafe-eval` em scripts), e nenhum texto do servidor vira HTML (R6). Só com isso, um atacante não consegue rodar código.
- **`freezePrototype` desligado no Tauri:** sem scripts de terceiros e com a CSP acima, poluir o protótipo exigiria XSS, que o R6 já bloqueia. Ligar exige testar o app inteiro de novo; fica para depois da v1.
- **`chrono` sem manutenção (RUSTSEC-2026-0543):** é um aviso de manutenção, não de vulnerabilidade. O painel só usa o `chrono` para a hora local de datas e agendamentos. Trocar por outra biblioteca fica para depois da v1. Os outros avisos do `cargo audit` (`zbus_names`, `zvariant`, `zvariant_derive`) vêm de dependências só do Linux e não entram no build do Windows.

## Revisão da v1.0 (#77)

Revisão feita em 19/12/2026, comparando cada risco com o que foi construído.

| Verificação                             | Resultado                                                                                                                                                                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm audit`                             | 0 vulnerabilidades                                                                                                                                                                                                                                         |
| `cargo audit`                           | 0 vulnerabilidades; 4 avisos de manutenção (ver "Riscos aceitos na v1")                                                                                                                                                                                    |
| CodeQL e Dependabot                     | Nenhum alerta aberto                                                                                                                                                                                                                                       |
| Secret scanning e push protection (R16) | Ligados no GitHub                                                                                                                                                                                                                                          |
| Capabilities (R14)                      | Só `core:default` e `core:window:allow-set-title`; o plugin de notificação é usado só pelo Rust                                                                                                                                                            |
| CSP (R14)                               | `default-src 'self'`, imagens só de `mc-heads.net`, `connect-src` só do IPC; `scripts/csp.test.ts` falha se mudar                                                                                                                                          |
| Comandos sem nível                      | Nenhum: os testes de `seguranca/nivel.rs` garantem que todo comando registrado tem nível, confere o próprio nível e, se age, vai para o histórico                                                                                                          |
| R1, R12 (comandos e nomes)              | `normalizar` e construtores tipados; listas `comandos`, `nomesJogador` e `idsJogo` nos testes                                                                                                                                                              |
| R2 (shell)                              | O `java` é iniciado direto, com argumentos separados; os outros processos do código são só os servidores falsos dos testes e o `explorer.exe` (pasta de backups, BlueMap local e link do Spark conferido como `https://spark.lucko.me/<letras e números>`) |
| R3, R4, R5 (caminhos e zip)             | Guarda `resolver_dentro`; restauração com limite total (64 GB), razão de compressão máxima de 1000 e lista `entradasZip`                                                                                                                                   |
| R6 (texto do servidor)                  | Nenhum `dangerouslySetInnerHTML`, `innerHTML` nem `eval` no front; lista `textoServidor` testada em Início, Console, Jogadores, Backups, Desempenho, Rede, Mundo, Mods e na bandeja                                                                        |
| R7 (RCON)                               | O cliente só conecta em `127.0.0.1`; a senha nunca aparece em erro nem em log                                                                                                                                                                              |
| R9 (`.jar`)                             | Implementado nesta revisão: confirmação com nome, versão, tamanho e SHA-256 antes de copiar, mesmo sem conflito; o Rust recusa se o arquivo mudou entre a conferência e o clique                                                                           |
| R10 (mudança externa)                   | Risco aceito (ver "Riscos aceitos na v1")                                                                                                                                                                                                                  |
| R13 (log)                               | Linha cortada em 4096 caracteres; buffer limitado a `LINHAS_GUARDADAS`                                                                                                                                                                                     |
