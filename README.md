# Organizer Clinica (antes "Trilha de Reforçadores")

App (PWA) de economia de fichas para acompanhar exposições da hierarquia SUDS.

- **Paciente** (`index.html`): abre um link com um código secreto, sem criar conta, e instala o app na tela inicial.
  Cada atividade feita no dia vale 1 ponto. Ao marcar uma atividade, pergunta como foi de verdade — a escala de
  Realidade da planilha (0/25/50/75/100), que dá para pular ou editar depois pelo próprio chip. Quando falta pouco
  para um reforçador, o app avisa: faltando 5 pontos para reforçadores de até 99 pontos, e faltando 10 para os de
  100 ou mais. Ao alcançar um reforçador, aparece uma comemoração (confete, balões ou fogos). Marcações feitas sem
  internet ficam guardadas e são enviadas depois.
- **Psicóloga** (`admin.html`): entra com e-mail e senha, cadastra pacientes, edita reforçadores e atividades
  (sempre em ordem crescente: reforçadores pelos pontos, atividades pelo SUDS), vê os pontos e o histórico, faz
  ajustes manuais e gera o link ou QR code de acesso. Cada paciente tem duas abas: *Formulação* e *Paciente*. Os pontos, o histórico
  e a configuração da trilha ficam em Formulação → Recursos → *Ativação comportamental* (*Acompanhar* e *Configurar*), onde
  "Evolução por atividade" mostra a sequência de respostas de Realidade de cada atividade — o número caindo com a repetição é
  sinal de que a ansiedade real está diminuindo com a exposição.

Os dados ficam no [Supabase](https://supabase.com) (plano gratuito). O site é estático e está publicado na
[Vercel](https://vercel.com) (plano gratuito): **https://trilha-vert.vercel.app/**

- Painel da psicóloga: https://trilha-vert.vercel.app/admin.html
- A paciente recebe o link gerado no painel: `https://trilha-vert.vercel.app/?p=CODIGO`

## Estrutura

```
supabase/schema.sql   tabelas, regras de acesso (RLS) e funções usadas pelo app da paciente
supabase/functions/analisar-caso/   função que manda a formulação anonimizada para o Claude
web/                  site estático (o que vai para a Vercel; Root Directory do projeto = "web")
  index.html, patient.js   app da paciente
  admin.html, admin.js     painel da psicóloga
  core.js, app.css         regras de pontuação, telas e comemorações compartilhadas
  hoje.js                  tela Hoje (inicial): próxima sessão, linha do dia, o que pede atenção, aniversários, próximos dias
  app-novo.css             visual novo do app da paciente (html.app): letras do painel, nome da aba em título grande, abas
                           embaixo com ícones; sempre claro
  painel.css               visual novo do painel (html.painel): cores da paleta por --t-*, fundo claro/escuro/igual ao
                           aparelho (html[data-fundo]), letras Bricolage Grotesque + Geist, menu lateral e abas do celular
  sw.js, manifest.webmanifest, icons/   PWA (instalação e uso sem internet)
  config.js                URL e chave pública do Supabase
  case.js, case.css        aba Formulação (anamnese, metas, formulação, conceitualização, plano, prontuário, recursos)
  importar.js              lê formulações antigas em Excel (modelo "Formulação de caso")
  anamnese.html, anamnese.js, anamnese-campos.js   anamnese que a paciente preenche pelo link
  library.js, library.css  Biblioteca de materiais (PDF e imagens) com modo apresentação
  consulta.js              Consulta clínica: IA que procura na Biblioteca e pesquisa na internet, com fontes
  criar.js, criar.css      Criar com IA: materiais para as sessões (folha para imprimir) e conteúdo para o Instagram
  aniversarios.js, .css    Aniversários: calendário do ano e próximos dias, pela data de nascimento da anamnese
  financeiro.js, .css      Financeiro: sessões, faltas cobradas, mensalidades (por mês ou quinzenal, pelas sessões da agenda), reajuste por atraso, despesas e análise do ano (tabelas fin_*)
  agenda.js, .css          Agenda: horário fixo de cada paciente (semanal ou quinzenal), sessão desmarcada e extra (tabelas agenda_*)
                           e Google Agenda nos dois sentidos, sem login no Google (função agenda: GET ?t= = .ics das sessões
                           para o Google assinar; POST logada = lê o endereço secreto iCal dela; publicar com verify_jwt desligado)
                           Compromisso do Google com o nome da paciente no mesmo dia e perto da hora = a mesma sessão (aparece
                           uma vez, com a marca G); horário repetido no Google de quem não tem horário fixo vira sugestão para cadastrar
  supabase/functions/material-paciente  Material da Biblioteca no app da paciente: confere o código do link (função
                           patient_material, só para a chave de serviço) e devolve um link do Storage que vale 10 minutos;
                           publicar com verify_jwt desligado
  fin-importar.js          Financeiro > Importar planilha: qualquer modelo (xlsx/ods/numbers/csv), com ou sem cabeçalho, em linhas
                           ou em grade; reconhece as colunas pelo título e pelo conteúdo, confere e importa, sem duplicar o
                           que já está lançado; diz o que ficou de fora (aba, linha, motivo); desfazer a última importação
```

## Configuração (uma vez)

1. **Criar o projeto no Supabase**: em supabase.com, crie uma conta e um projeto (região São Paulo).
2. **Criar o banco**: no projeto, abra *SQL Editor*, cole todo o conteúdo de `supabase/schema.sql` e clique em *Run*.
3. **Criar o login da psicóloga**: em *Authentication → Users → Add user → Create new user*, informe o e-mail
   e uma senha e marque *Auto Confirm User*.
4. **Bloquear cadastros novos**: em *Authentication → Sign In / Providers*, desligue *Allow new users to sign up*.
   Assim ninguém consegue criar conta pelo painel.
5. **Ligar o site ao banco**: em *Project Settings → API*, copie a *Project URL* e a chave *anon public*
   para `web/config.js`. A chave anon é pública por design: a proteção vem das regras do banco.
6. **Publicar**: publique a pasta `web/` (veja abaixo).

## Ligar a IA (Formulação, Prontuário, Consulta clínica e Criar com IA)

*Analisar com Claude*, *Organizar com IA*, a *Consulta clínica* e o *Criar com IA* chamam a função `analisar-caso` do Supabase,
que guarda a chave da Anthropic (a chave nunca vai para o site). Sem a chave, os botões só avisam que a IA
não está ligada; copiar e colar continua funcionando.

1. Em [platform.claude.com](https://platform.claude.com): criar a conta, pôr crédito (*Settings → Billing*),
   definir um limite mensal de gasto (*Settings → Limits*) e criar uma chave (*Settings → API keys*). A
   assinatura do Claude no site não vale para a API. A pesquisa na internet da Consulta vem ligada; se der
   erro, conferir *Settings → Capabilities → Web search* (custa US$ 10 a cada 1.000 pesquisas, além do texto).
2. No Supabase: *Edge Functions → Secrets* (ou *Project Settings → Edge Functions*) → adicionar
   `ANTHROPIC_API_KEY` com a chave.
3. Opcionais: o modelo de cada tarefa, `ANTHROPIC_MODEL_CASO` (Formulação) e `ANTHROPIC_MODEL_PLANO` (ideias do plano),
   com padrão `claude-opus-5-5`; `ANTHROPIC_MODEL_EXTRAIR` (ler as notas), `ANTHROPIC_MODEL_SESSAO` (Prontuário),
   `ANTHROPIC_MODEL_REVISAR` (Organizar as sugestões), `ANTHROPIC_MODEL_CONSULTA` (Consulta), `ANTHROPIC_MODEL_RECURSO`
   (materiais para as sessões) e `ANTHROPIC_MODEL_MARKETING` (Instagram), com padrão `claude-sonnet-5-5` (também aceita
   `claude-haiku-5-5`, mais barato); e `IA_EMAILS` (e-mails que podem usar a IA, separados por vírgula, espaço ou
   linha; vazio = qualquer login do painel). Cada uso grava no log da função uma linha `uso` com tokens e custo
   estimado, sem nenhum texto (Supabase → Edge Functions → analisar-caso → Logs).
4. Limite de gasto por conta (para vender o app por assinatura): cada pedido à IA soma o custo estimado na tabela
   `ia_uso` da conta, e a barra lateral do painel mostra o uso do mês (avisa aos 80% e quando acaba). O limite em US$
   por mês fica em `ia_limites`, definido no SQL Editor: uma linha sem dono vale para todas as contas, e uma linha
   com o id da conta vale só para ela (exemplos no `schema.sql`). Passou do limite, a IA responde "O limite de IA
   deste mês acabou" até o dia 1º (fuso de Brasília). Sem nenhuma linha em `ia_limites`, não há limite. Gasto por
   conta no mês: `select u.email, sum(i.usd) from ia_uso i join auth.users u on u.id = i.owner
   where i.created_at >= date_trunc('month', now()) group by 1 order by 2 desc;`

Para publicar uma mudança na função: Supabase CLI (`supabase functions deploy analisar-caso`) ou o editor de
Edge Functions no painel do Supabase.

## Publicar na Vercel

O projeto está importado do GitHub na Vercel, com *Root Directory* = `web`. A cada push na branch `main`,
a Vercel publica sozinha, sem passo manual.

Para importar em outra conta: [vercel.com](https://vercel.com) → *Add New → Project* → escolher o repositório →
em *Root Directory* trocar `./` por `web` → *Framework Preset*: `Other` → *Deploy*. O domínio pode ser
personalizado depois em *Project Settings → Domains*.

Este repositório também tem um workflow de GitHub Pages (`.github/workflows/pages.yml`), mantido como
alternativa/backup; não é o endereço usado no dia a dia.

## Uso

- **Painel** (visual da nova versão, etapa 1 da troca tela por tela): no computador, menu lateral com os nomes, em dois
  grupos (Pacientes, Agenda, Financeiro | Biblioteca, Consulta clínica, Criar com IA, Aniversários, Cores) e, no pé, o uso
  da IA, o fundo (lua/sol), o olhinho, Atualizar e Sair; no celular, barra de cima e abas embaixo (Pacientes, Agenda,
  Financeiro e *Mais*, que abre o menu inteiro). **Fundo** (Cores → Fundo, ou lua/sol): Claro (padrão), Escuro ou Igual ao
  aparelho; vale para o painel neste aparelho (localStorage organizer-fundo); no escuro, o fundo leva o tom da paleta.
  O app das pacientes continua claro.
- **Hoje** (etapa 2b; a tela inicial do painel, `#hoje`): a próxima sessão em destaque (hora, quanto falta ou "em sessão
  agora", o que ficou para esta sessão na última nota com *Para a próxima*, a média do humor dela no app em 30 dias), a linha
  do dia (sessões do horário fixo sem as desmarcadas, extras e horários bloqueados), *Pede sua atenção* (pergunta 9 do PHQ-9
  acima de zero primeiro; escalas respondidas no app e exercícios registrados nos últimos 7 dias; anamnese enviada pelo link e
  ainda não aplicada; lançamentos a receber até hoje), aniversários dos próximos 7 dias e os próximos dias. Cada item abre a
  ficha na parte certa. Só lê o que já existe (web/hoje.js); pacientes arquivadas ficam de fora.
- **Agenda** (etapa 3): título grande com quantas sessões há no período e a navegação (‹ ›, *Hoje*). No Calendário, três
  vistas: **Semana** (padrão no computador; segunda a domingo, grade de horários com a linha do agora; sessões, desmarcadas
  apagadas, extras, bloqueios hachurados e compromissos do Google tracejados; o que não tem hora fica numa faixa em cima;
  compromissos ao mesmo tempo ficam lado a lado), **Dia** (padrão no celular, com os dias da semana para escolher) e **Mês**
  (o calendário de antes). Tocar numa sessão abre o mesmo quadro de antes (pagamento, WhatsApp, para retomar, desmarcar).
  A vista escolhida fica guardada no aparelho (localStorage organizer-agenda-vista).
- **Financeiro** (etapa 4): título grande com o mês ao lado; os quatro números do mês (recebido, despesas, saldo e a receber)
  em tipografia grande, sem caixas, com uma linha de contexto cada; as abas e o que há nelas continuam como antes.
- **Ferramentas** (etapa 5): Biblioteca, Consulta clínica, Criar com IA, Aniversários e Cores com o mesmo cabeçalho (frase curta
  e título grande; `CAB_FERR` em admin.js); em Cores, as seções Fundo e Paleta.
- **App da paciente** (etapa 6): as mesmas letras do painel, "Olá, nome" e o nome da aba em título grande, cartões lisos,
  pontos em número grande e as abas embaixo, com ícones, como num app de celular. Continua sempre claro. O service worker
  (sw.js, cache trilha-v2) guarda também o app-novo.css.
- **Detalhes do protótipo** (depois das 6 etapas): na lista de pacientes, a fase atual e o anel com quanto do plano de
  tratamento já foi feito (`TrilhaCase.planoResumo`) e a carinha do humor médio no app nos últimos 30 dias; na tela Hoje, a
  linha do humor dia a dia e *Começar a nota* (abre Notas de sessão com uma nota de hoje, já com a pauta da anterior; não
  duplica); no Financeiro, a variação do recebido sobre o mês anterior, *Importar planilha* no alto e a Análise do ano primeiro
  (para a secretária, Receitas), com o gráfico nas cores da paleta, o mês aberto em destaque e *A receber* por paciente ao lado.
  Gráfico do ano como no protótipo: sem números no eixo (estão no detalhe e na tabela), duas linhas de referência, barras
  arredondadas. Transições: ao mudar de tela, a entrada espera a tela ficar pronta (sem `[data-carregando]` e sem mudar por um
  instante, no máximo 1,5 s; `#main.prepara`) e anima uma vez só (admin.js `entrada`, com `element.animate`): o título sobe por
  trás de uma máscara, os blocos sobem em sequência e as barras crescem. Telas que buscam dados marcam o aviso de carregando
  com `data-carregando`; a lista e a tela Hoje só se redesenham quando algo mudou. Trocar a parte da ficha ou a aba do app
  entra suave. Nada se mexe com "reduzir movimento" ligado no aparelho.
- **Menu recolhível**: no computador, o botão « ao lado da marca deixa o menu só com os ícones (o nome aparece ao passar o
  mouse); o aparelho lembra (localStorage organizer-menu-recolhido).
- **Horário fixo na ficha**: ao lado de "quartas, 10:00 · semanal", *Mudar* (ou *Definir horário*) troca a frequência
  (semanal/quinzenal), a primeira sessão (que dá o dia da semana) e a hora, ou deixa *Sem horário fixo*. O "semanal" não é
  dedução: é o que foi escolhido em Horários fixos (que vem marcado como semanal ao preencher) ou na sugestão do Google.
- **Importar planilha**: os avisos (falta a coluna da data ou do valor) ficam na própria tela, ao lado de *Conferir*;
  aceita datas com hora ("05/03/2025 14:00"), com o dia da semana na frente e por extenso ("5 de março de 2025"); quando
  nada é reconhecido, mostra exemplos das datas e valores que não entendeu; depois de importar, abre a Análise do ano do
  período importado e avisa de que mês a que mês entrou.
- **Importar planilha, qualquer layout** (ideias da Beatriz, dez/2026):
  - *Colunas*: cada aba acha o seu cabeçalho (ou vive sem ele) e sugere as colunas pelo título conferido pelo conteúdo;
    sem título que ajude, só pelo conteúdo ("Quem", "Quanto", "Pago em" funcionam). Embaixo de cada escolha aparece o que
    a coluna tem ("✓ 48 datas", "Só 0 de 8 parecem datas (tem “Ana”). Será que é outra coluna?"). Campo novo: *Tipo*
    (entrada/saída).
  - *Formatos*: datas com "14h", "qua, 05/03 às 14h30", 2025/03/05, 20250305, americana quando não tem dúvida, por
    extenso; valores com R$, milhar, ponto ou vírgula, parênteses, palavras ("150 pix"). "2x 150" não vira valor:
    vai para a lista do que ficou de fora.
  - *Situação*: sim/não, FALSO, ✓/✗, forma de pagamento (pix = pago) e coluna com a data em que pagou (pago_em = essa
    data; em branco = a receber).
  - *Estrutura*: título de mês acima do cabeçalho ou no meio das linhas ("MARÇO 2025") vale para as linhas de baixo;
    célula mesclada em várias linhas e data em branco usam a data de cima (e a tela avisa).
  - *Grade*: pacientes nas linhas e datas ou meses nas colunas (ou pacientes nas colunas e datas nas linhas). Cada
    célula com valor vira uma receita; "x" ou um número pequeno (1 a 8 = quantas sessões) usa o valor da sessão (de
    uma coluna "Valor da sessão" ou do campo que aparece); "F"/"falta" fica de fora.
  - *Abas*: "Resumo", "Gráfico" e as ocultas vêm desmarcadas (não duplicam totais); a conferência diz quanto saiu de cada
    aba e por que uma não deu nada.
  - *Nomes*: só liga à paciente quando o nome bate de verdade (nome completo, ou nome e sobrenome). Só o primeiro nome
    ou um sobrenome diferente entra **como está escrito** (pode ser quem não é mais paciente), com a sugestão ao lado e
    *Usar as sugestões*; ligado à mão, o que estava escrito fica na descrição quando não é o nome dela. Importar de novo
    não duplica nem o que entrou sem paciente.
  - *Avisos*: arquivo que não é planilha (PDF, Word, imagem) diz o que fazer; planilha com senha, corrompida ou vazia
    também; quando nada sai, a tela lista por quê (por aba) e oferece *Baixar um modelo de planilha* (Data; Paciente;
    Valor; Pago).
- **Prontuário importado**: o PDF perde as linhas que se repetem iguais no começo/fim de toda página (nome, CRP,
  "Emitida em", número da página), e a frase cortada pela página volta a ficar inteira. Nota de sessão e sessão do
  prontuário importadas de arquivos separados, no mesmo dia, são ligadas (não aparecem mais como "sem prontuário"). A
  sessão criada a partir da nota pega a hora do título ("Sessão 04/08 (14h)" → 14:00).
- **Horário fixo com histórico** (coluna `agenda_horarios.anteriores`, rode o schema.sql): na ficha (*Mudar*) e em Agenda →
  Horários fixos (*Mudar*), quem já tem horário escolhe *A paciente passou para outro dia, hora ou frequência* (pede a
  primeira sessão no horário novo; o antigo vale até a véspera e fica em "Horários anteriores") ou *Corrigir* (estava
  errado desde o começo). Agenda, Hoje, contas do Financeiro e pacotes calculam cada mês com o horário que valia; o feed do
  Google vira uma série por horário (a antiga com UNTIL). Apagar um horário anterior tira as sessões daquele período. Quem
  não tem horário continua com os campos que salvam sozinhos. Banco sem a coluna: funciona como antes e o editor avisa.
- **Anamnese de cada psicóloga** (ferramenta *Anamnese* no menu, anamnese-modelo.js): esconde as perguntas padrão que não
  usa e cria as dela (texto longo/curto, data, escolher uma, marcar várias) em temas que existem ou novos (entram antes de
  "Futuro"); editar, tirar (fica em "Perguntas que você tirou", com *Voltar a usar*). Salva sozinho em user_metadata.anamnese
  e em config.anamnese de cada paciente (paciente nova já nasce com ele); limite de 80 perguntas no link (o que
  patient_send_anamnese aceita). *Ver como a paciente vê* abre anamnese.html?previa=1 (modelo guardado no navegador, sem
  enviar). O link mostra um tema por vez ("Parte 2 de 6", barra, Voltar/Continuar; abre em "Continuar de onde parei");
  "marcar várias" chega como "a; b". Na ficha, as perguntas do modelo, mais qualquer pergunta que já tenha resposta
  (escondida ou tirada depois): nada some. Sem mudança no banco.
- **Recursos novos da ficha** (ideias da Beatriz, versões próprias): **Roda da vida** (áreas sugeridas que ela renomeia,
  tira ou acrescenta até 12; nota de 0 a 10 e "quer chegar a"; roda em fatias com a meta tracejada; *Guardar a roda de
  hoje* e *Comparar com* uma roda anterior, dizendo o que subiu e caiu; folha para imprimir, que serve em branco) e
  **Ciclo de manutenção** (gatilho → pensamentos → emoções e corpo → comportamentos → consequências, em volta de uma
  elipse, mais *Como quebrar o ciclo*; vários ciclos por paciente; folha para imprimir). As **Metas (LDM)** ganharam prazo
  e andamento de 0 a 10 (com barra), também na impressão e no resumo para a IA.
- **Olhinho**: esconde também o valor a receber em *Pede sua atenção* (Hoje) e os valores do balão do gráfico do ano.
- **Ícone da aba do painel**: a marca do menu (quadrado com a barrinha), na cor da paleta escolhida (icons/marca.svg de reserva).
- **Pacientes** (etapa 2a): a lista (busca pelo nome, sem acento; filtro Todas/Semanais/Quinzenais/
  Arquivadas; cada linha com o horário fixo da Agenda). *Nova paciente* fica no topo da lista. A ficha abre com o nome
  grande e o horário, as abas *Ficha* e *Link, app e cadastro* (editar, arquivar, excluir, link) e as partes numa coluna à
  esquerda (Caso e Recursos; em tela estreita, uma faixa que rola). O endereço guarda a tela (`#hoje`, `#pacientes`,
  `#paciente-<id>`, `#agenda`, `#fin`...): recarregar mantém a ficha aberta e o voltar do navegador funciona. O **olhinho** esconde nomes e dados de identificação (asteriscos na lista, campos mascarados) para gravar a tela; vale
  só na tela, a impressão sai normal, e fica lembrado no aparelho. **Arquivar** (aba Paciente) tira da lista quem
  terminou o acompanhamento, sem apagar nada (ids em user_metadata.arquivados); o filtro *Arquivadas* da lista mostra de novo.
- **Psicóloga**: *+ Paciente* → abre em Ativação comportamental → *Configurar*: cadastrar reforçadores e atividades (o botão *Colar lista* aceita
  colunas copiadas do Excel; a lista se ordena sozinha) → aba *Paciente* → enviar o link ou mostrar o QR code.
  Com o *Celular (WhatsApp)* salvo (no cadastro ou na aba Paciente), *Enviar no WhatsApp dela* abre direto a
  conversa com ela, com a mensagem pronta; sem celular, o WhatsApp abre a lista de conversas para escolher.
  Para acompanhar: Formulação → Recursos → *Ativação comportamental*.
- **Anamnese pela paciente**: aba *Paciente* → *Anamnese para ela preencher* → *Enviar pelo WhatsApp*. As respostas
  entram sozinhas na Anamnese quando a psicóloga abre a Formulação (campos vazios; os diferentes ela escolhe).
- **Prontuário**: guarda só a evolução de cada sessão (data e horário); as anotações ficam nas Notas de sessão e a
  sessão do prontuário fica ligada à nota (nota_id). A IA escreve o prontuário da sessão com as regras da Beatriz (título "PRONTUÁRIO: SESSÃO DD/MM (horário)", um parágrafo, ética e
  sigilo do CFP; os prontuários das sessões anteriores vão como ficha de continuidade); *Escrever de novo pela nota*
  refaz. Anotações escritas no prontuário antes dessa mudança viraram notas de sessão (mesma data), sem perder nada. A *Introdução do prontuário*
  (identificação da Anamnese + um parágrafo de anamnese, que a IA escreve com as mesmas regras) abre o prontuário
  impresso. *Importar Word ou PDF* traz prontuários antigos: cada sessão do arquivo (título como "PRONTUÁRIO: SESSÃO
  20/10 (14h)") vira uma sessão, com data e horário, e entra como histórico e continuidade. *🎤 Ditar* (nas Notas de sessão) escreve a anotação pela voz (no Chrome do computador o reconhecimento roda no próprio aparelho; em navegadores que só fazem isso on-line, pede confirmação antes).
- **Notas de sessão**: Formulação → *Notas de sessão* (ao lado do Prontuário, mas fora dele). Uma nota por sessão, com
  a data, ditado por voz e três quadros: *pauta* (o que levar), *anotações da sessão* e *para a próxima* (a nota seguinte
  já começa com isso na pauta; vai para o prontuário como plano de ação). Fechada, a nota mostra só um resumo. *Levar para as outras abas*: a IA lê a nota anonimizada e sugere o que vai para a
  Formulação, a Conceitualização, as Metas e a Linha da vida, e em seguida escreve o prontuário da sessão (aba
  Prontuário, ligado à nota; *Gerar prontuário* faz só essa parte). Na Formulação, as sugestões ficam dentro da caixa
  *Das outras abas*, como itens de lista (Inserir / ×). A IA lê cada nota como supervisora clínica: recebe o que já está
  escrito no caso e as sugestões pendentes, para não repetir, e junta o mesmo assunto em texto corrido com ";".
  O Organizar roda sozinho, sem botão: ao abrir uma aba com 6 ou mais sugestões, das quais pelo menos 3 ainda não revisadas, e
  depois do Levar todas. Revisa as pendentes com o Sonnet (modo "revisar"): junta as do mesmo assunto de sessões diferentes e tira as repetidas e as que não ajudam. Na conferência de
  nomes, ela toca nos que são nomes: ficam em d.nomes (viram [nome]) e o resto em d.nao_nomes. *Gerar os prontuários de
  todas* faz o prontuário de cada nota de sessão que ainda não tem. *Levar todas para as outras abas* (nas Notas e no alto da Formulação) lê, uma a uma, as notas que
  a IA ainda não leu, conferindo antes os nomes de todas de uma vez (sem o prontuário de cada uma). Cada sugestão aparece embaixo do campo onde entraria
  (o menu mostra quantas esperam em cada aba; a nota só mostra o resumo, com atalhos): ela edita, *Inserir* ou ×
  descarta ali mesmo, junto com o que já está escrito, e o que entra leva "(sessão dd/mm/aa)". O que já estiver lá não
  se repete. O pedido à IA leva a pergunta de cada campo, como na tela, para cada item cair no lugar certo. *Importar Word ou PDF* (.docx, PDF com texto ou .txt) põe o
  texto do arquivo numa nota (data = última alteração do arquivo; itens levados entram com "(documento dd/mm/aa)").
  Arquivo com várias sessões (títulos como "PRIMEIRA SESSÃO 10/03", "2ª sessão - 17/03", "Sessão 3 (24/03/2025)" ou só a
  data na linha) vira uma nota por sessão, com a data do título (sem ano: o mais recente que mantém a ordem); o que vem
  antes da 1ª sessão fica numa nota à parte. Também valem "TERAPIA 12/06 ÀS 15H" (terapia, psicoterapia, consulta,
  encontro, retorno, atendimento + data ou número), linha curta em maiúsculas com data, "Data: 17/03",
  "Segunda-feira, 24 de março" e "17 mar 2025". Toda nota de arquivo tem *Separar por sessão*: junta as notas da mesma
  importação e separa de novo (as sessões que já existiam mantêm a data; se nada mudou, não mexe; se não achar
  títulos, ela pode escrevê-los no texto e clicar de novo). Arquivo grande vira várias notas (até 40 mil caracteres cada). Word antigo
  (.doc) e PDF escaneado não são lidos.
- **Metas (LDM)**: em ordem de prioridade (↑ ↓ mudam a ordem), ✓ marca a dificuldade superada (com data) e *Ver só as
  dificuldades* recolhe os cartões para abrir um por um. Na *Formulação*, *Ocultar sugestões das outras abas* esconde os
  quadros "Das outras abas" (a escolha fica guardada no navegador).
- **Tarefa gradativa**: Formulação → Recursos → *Tarefa gradativa*. Os degraus vão do mais fácil (embaixo) ao mais
  difícil (*+ Degrau* ou *Colar lista*, ↑ ↓ para reordenar, ✓ para marcar o que ela já conseguiu). A escada é desenhada
  na hora e sai em *Imprimir / PDF*, *Baixar imagem* (PNG para mandar pelo WhatsApp) ou *Compartilhar*; *Levar degraus
  para o app dela* transforma os degraus em atividades.
- **Cartas de intimidade**: Formulação → Recursos → *Cartas de intimidade*. Baralho próprio (*Encontros*, texto em
  `web/cartas.js`), em 4 fases: Conhecer-se (individual), Conversar, Tocar sem pressa e Explorar juntos (foco
  sensorial). Clicar na carta vira; *Embaralhar*, *Virar todas para baixo*, *Marcar como feita* (guarda a data) e *Tela
  cheia* (só as cartas, para mostrar na sessão; Esc sai). Em *Editar as cartas* ela muda o texto, tira cartas do
  baralho ou cria as dela; isso vale só para aquele caso. A fase em que o caso está fica guardada.
  Em *No app da paciente* ela marca as fases e clica *Liberar no app dela*: uma cópia dessas fases (com as edições do
  caso) vai em `patients.config.cartas`, e o app da paciente ganha a aba **Cartas**, estilo flashcard: uma carta por
  vez, toque para virar, ‹ › (ou setas do teclado, ou arrastar no celular) para passar, *Embaralhar* e troca de fase; a
  posição fica guardada no aparelho. Mudou carta depois? O quadro avisa e *Atualizar no app dela* manda de novo;
  *Tirar do app* some com a aba. Salvar a Configuração não mexe nas cartas.
- **Importar formulação antiga**: Formulação → *Importar arquivo*. Planilha (.xlsx do modelo): mostra o que achou antes
  de gravar e só preenche o que estiver vazio. Word ou PDF: vira uma nota de sessão (veja acima) e a IA distribui.
- **Imprimir / PDF da Formulação**: abre *O que vai no PDF?* com as partes para marcar (já vem marcada a parte aberta;
  *Marcar tudo* = a formulação inteira, sem o prontuário). Com uma parte só, o título e o nome sugerido do arquivo são
  dela (ex.: "Conceitualização - Ana").
  A *Formulação* e a *Conceitualização* saem como folha de formulário (quadros com borda; o diagrama com as caixas
  ligadas e as 3 situações lado a lado), cada uma numa folha A4: com pouco texto os quadros crescem até encher a
  página, com muito texto a folha toda encolhe para caber.
- **Plano de tratamento**: gira em torno das metas: *Trazer as metas* (cada uma pede a fase, com os obstáculos; o item
  fica ligado à meta e acompanha quando ela muda) e, em cada fase, *Ideias da IA
  para esta fase* ou *para todas as fases* (o que trabalhar + como, a partir do caso anonimizado; nada entra sem ela
  inserir). Os itens têm ↑ ↓ para mudar a ordem, e o *como* cresce com o texto. As fases intermediária e final
  aparecem sempre (mesmo vazias); *+ Fase* cria outra.
- **Cores**: na barra lateral. 11 paletas (Café, a original, Sálvia, Oceano, Lavanda, Rosé, Grafite, Cinza, Branco, Preto, Amarelo e Chocolate), com contraste
  conferido. A escolha fica na conta da psicóloga (user_metadata.tema) e vai na config de cada paciente
  (config.tema), então o app delas segue; ouro/coral e as cores do SUDS e da Realidade não mudam.
- **Biblioteca**: na barra lateral. PDF e imagens até 50 MB; PowerPoint/Canva entram salvos como PDF.
  No modo apresentação: digitar a página e Enter vai direto para ela; zoom com − / + (ou Ctrl + roda, pinça no
  celular, teclas + − 0), arrastar para ver o resto quando ampliado.
- **Diário do humor** (Recursos): a paciente registra no app (aba Humor, se liberado em Paciente ou no próprio recurso)
  uma carinha de 1 a 5, as emoções e o que aconteceu, até 7 dias para trás (coluna days.humor, função patient_set_humor,
  que recusa se o diário não estiver liberado). O painel mostra o gráfico do mês, os meses comparados, as emoções e o
  dia a dia; a psicóloga também registra ou corrige por ali.
- **Supervisões** (ao lado de Notas de sessão): o que levou, as orientações e o que vai aplicar. Não vai para a IA,
  para o prontuário nem para o app.
- **Ativação comportamental**: compara o mês (ou a semana) atual com até 5 anteriores e mostra o dia a dia do mês
  (calendário e o que ela fez em cada dia, com a Realidade).
  O texto dos PDFs é extraído no navegador ao enviar e entra na Consulta clínica (PDF digitalizado como imagem
  não tem texto; materiais antigos: *Preparar* no cartão).
- **Pasta de recursos**: Formulação → Recursos → *Escolher recursos*. Cada paciente tem a própria lista: marque os recursos
  que fazem sentido para ela (os outros ficam guardados na pasta). Sem escolha, aparecem os que já têm algo dela. Tirar da lista
  não apaga nada.
- **Exercícios e materiais** (Recursos): pasta própria do Organizer (conteúdo original, técnicas clássicas da TCC):
  registro de pensamentos, respiração diafragmática, atividades que fazem bem, cartão de enfrentamento, horário da
  preocupação e cuidados com o sono (leitura). *Liberar no app* por paciente (config.exercicios) faz aparecer a aba
  *Exercícios* no app; o que ela registra volta para o painel (tabela `exercicio_registros`, função
  `patient_registrar_exercicio`; até 40 registros por dia). Para incluir um exercício: `EXERCICIOS` em core.js.
- **Mascote** (Link da paciente → *O que aparece no app dela*): bichinho-semente original que cresce com os dias em que ela
  usa o app (atividade marcada, humor, exercício, questionário): semente, brotinho (1 dia), broto (3), mudinha (7), botão (14) e
  florzinha (30). Registrou hoje = feliz; há até 2 dias = tranquilo; mais que isso = cochilando. Nunca pune: não perde fase nem
  "adoece". Ela toca para ele falar e, em *Cuidar*, escolhe nome e cor (ficam só no celular dela, `trilha.mascote`). Sem banco
  novo: usa o que o app já recebe. Some no Questionário e nas Cartas para não distrair. Desenho e regras: `mascoteSVG`,
  `mascoteEstado` e `mascoteDias` em core.js.
- **Aba Materiais no app** (antes "Exercícios"): mostra o que foi liberado em três partes: *Seu modelo cognitivo* (botão
  *Mandar para o app dela* em cada exemplo do Modelo cognitivo; vai uma cópia do texto em `config.modelo`; se você mudar o
  exemplo depois, aparece *Atualizar no app*), *Da sua psicóloga* (Exercícios e materiais → *Da sua Biblioteca* → *Liberar no
  app*; `config.materiais` guarda só id, título e tipo) e *Exercícios*. O arquivo continua privado no Storage: ao tocar, o app
  pede um link à função `material-paciente`, que vale 10 minutos. Imagem abre dentro do app; PDF abre numa nova tela.
- **Modelo cognitivo** (Recursos): psicoeducação de 1º nível com um exemplo dela (situação → pensamento automático → emoção →
  comportamento/resposta fisiológica, com as setas de volta). Diagrama desenhado na hora; entra no *Imprimir / PDF*.
- **Escalas** (Recursos): DASS-21 (Lovibond & Lovibond, domínio público; versão brasileira de Vignola & Tucci, 2014), PHQ-9 e
  GAD-7 (domínio público; pontos de corte dos artigos originais) e SAST (versão brasileira de Silveira et al., 2000, corte 6).
  No PHQ-9, pergunta 9 acima de zero: aviso em destaque no painel e, no app, onde pedir ajuda (CVV 188). Para incluir uma escala:
  `ESCALAS` em core.js e o número de itens/resposta máxima em `patient_responder_escala` (schema.sql).
  *Pedir no app* faz aparecer a aba *Questionário* no app dela (uma frase por vez; some depois que ela responde; ela não vê a
  pontuação). *Repetir no app* (só uma vez, toda semana, a cada 2, 3 ou 4 semanas; `config.escalas[].cada` em dias) faz o
  questionário voltar sozinho ao app quando passa o intervalo desde a última resposta, no app ou na sessão (`escalaPendente`
  e `escalaProxima` em core.js; o painel mostra quando volta). Sem mudança no banco. *Aplicar agora* marca as respostas na sessão. Pontuação ×2 com os pontos de corte de 2004, um gráfico por
  subescala com as faixas ao fundo e a tabela com as respostas. Tabela `escala_respostas`, função `patient_responder_escala`.
- **Diário do humor, texto só da paciente**: no app, se ela desmarcar *Minha psicóloga pode ler o que escrevi*, o texto fica só no
  celular dela; no banco ficam a carinha, as emoções e a marca `p` (o painel mostra que ela escreveu algo só para ela).
- **Pacote de sessões** (Financeiro → Valores → *Pacote*, com o valor do pacote e quantas sessões vêm nele): o pacote é um
  lançamento com o número de sessões; as sessões da Agenda, a partir do início dele, vão descontando (do mais antigo que ainda
  tem sessão). A Agenda mostra "sessão 2 de 4 do pacote"; o Financeiro avisa quando falta 1, quando acabou ou quando já houve
  sessão fora do pacote, com *Lançar pacote novo*. Avulsa continua sendo *Por sessão*.
- **Agenda**: cada sessão mostra se está paga ou a receber (do Financeiro; mensalidade e "sessão 2 de 4 do mês" para quem paga por
  mês). Ao abrir uma sessão: *Para retomar* (o que ficou "para a próxima" na última nota) e *Pedir confirmação no WhatsApp*
  (abre a conversa com a mensagem pronta; não envia sozinho). *Bloquear horário*: supervisão, almoço, folga, uma vez ou toda
  semana (tabela `agenda_bloqueios`; não vai para o Google nem para o app).
- **Secretária**: Agenda → aba *Secretária* → a psicóloga cadastra o e-mail dela (tabela `equipe`). Quem administra o
  Organizer cria a conta no Supabase (Authentication → Add user, com o mesmo e-mail e *Auto Confirm*: só vale e-mail
  confirmado). Ao entrar, ela vê só a Agenda (sem Google e sem as notas) e o Financeiro (sem importar planilha e sem mudar a
  regra de atraso) da psicóloga; o que ela lança ou bloqueia fica na conta da psicóloga. As pacientes (nome e celular) chegam
  por `secretaria_contexto()`; a ficha, o app (days), as escalas e a tabela patients ficam fechados para ela (RLS + funções
  `sou_secretaria_de`, `secretaria_do_paciente`, `paciente_de`). Tirar o acesso vale na hora. Uma psicóloga por secretária.
- **Consulta clínica**: na barra lateral, fora das pacientes. A IA procura nos PDFs da Biblioteca, pesquisa a
  literatura atual na internet, cruza as duas e cita as fontes (material e página, ou link). Fica no histórico.
  **Memória**: a resposta que ela marca como *confiável* vira fonte das próximas perguntas parecidas (a IA consulta
  a memória primeiro, depois a Biblioteca, depois a internet). Enquanto ela escreve, aparecem as perguntas
  parecidas já feitas, para abrir de graça.
- **Criar com IA**: na barra lateral, fora das pacientes. *Recurso para a sessão*: ficha, registro, psicoeducação,
  exercício guiado, tarefa de casa, hierarquia de exposição, cartão de enfrentamento ou dinâmica; a IA procura antes
  nos PDFs da Biblioteca e sai uma folha pronta para *Imprimir / PDF* (as notas para a psicóloga e as fontes ficam
  fora da impressão). *Instagram*: carrossel, post, Reels, stories ou ideias do mês, seguindo as regras de
  publicidade do CFP, com a assinatura (nome e CRP) guardada no login; cada slide, legenda e hashtags tem o próprio
  *Copiar*. Nos dois: *Pedir um ajuste à IA*, *Editar texto* e histórico em *Já criados*.
- **Paciente**: abrir o link → *Adicionar à tela inicial* → *Ativar avisos*.
  No iPhone, os avisos só funcionam com o app instalado na tela inicial (iOS 16.4 ou mais novo).

### Limites conhecidos

- Os avisos aparecem quando ela marca uma atividade, com o app aberto ou em segundo plano. Lembretes com o
  app fechado (por exemplo "você ainda não marcou hoje") exigiriam Web Push com um servidor, que ainda não existe.
- Os pontos são acumulativos: alcançar um reforçador não desconta pontos. *Recomeçar ciclo* zera o total.
- A paciente pode marcar ou corrigir até 7 dias para trás.

## Privacidade

A tabela de pacientes guarda apenas o nome ou apelido digitado pela psicóloga, o celular (opcional, só para
abrir o WhatsApp; o link da paciente não recebe), a configuração e as marcações diárias. Recomenda-se usar só o primeiro nome ou um apelido. Quem tiver o link da paciente consegue abrir o app
dela; se o link vazar, use *Gerar novo código* no painel.
