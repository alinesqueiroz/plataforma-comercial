# Plataforma Comercial (v0.1)

Sistema de apoio ao vendedor para os 4 clientes. O estrategista (Luan) mantém a biblioteca de estratégia, o sistema lê as conversas, faz as rondas e prepara o próximo passo, e o vendedor revisa e envia pelo WhatsApp Web ou pelo Direct.

## Estrutura de pastas

Monte as pastas exatamente assim no seu computador:

```
plataforma-comercial/
├── supabase/
│   ├── schema.sql
│   └── functions/
│       ├── _shared/comum.ts
│       ├── ronda/index.ts
│       └── fechar-dia/index.ts
├── web/
│   ├── index.html
│   ├── app.js
│   └── config.js
└── extensao/
    ├── manifest.json
    ├── background.js
    ├── content.js
    ├── popup.html
    └── popup.js
```

## 1. Banco de dados (Supabase)

1. Crie um projeto novo em supabase.com (região São Paulo).
2. Abra **SQL Editor**, cole todo o `supabase/schema.sql` e rode. Ele cria as tabelas, as regras de acesso, os 4 clientes, as 6 etapas padrão de cada um e os 4 blocos do dia.
3. Em **Authentication > Users > Add user**, crie o seu usuário e o do vendedor (e-mail e senha).
4. No SQL Editor, cadastre os dois na equipe (troque os e-mails):

```sql
insert into perfis (id, nome, papel)
select id, 'Luan', 'estrategista' from auth.users where email = 'SEU-EMAIL';
insert into perfis (id, nome, papel)
select id, 'Vendedor', 'vendedor' from auth.users where email = 'EMAIL-DO-VENDEDOR';
```

## 2. Funções de IA (ronda e fechamento do dia)

1. Crie uma chave da API do Claude em console.anthropic.com.
2. Instale o Supabase CLI e, na pasta `plataforma-comercial`, rode:

```
supabase login
supabase link --project-ref ID-DO-PROJETO
supabase secrets set ANTHROPIC_API_KEY=sua-chave
supabase functions deploy ronda
supabase functions deploy fechar-dia
```

Modelos usados (dá para trocar sem mexer no código):
- Ronda: `claude-sonnet-5-5` (secret `RONDA_MODEL`), porque escreve as mensagens.
- Fechamento: `claude-haiku-5-5` (secret `FECHAMENTO_MODEL`), porque só organiza o que já aconteceu.

## 3. Painel web

1. Em `web/config.js`, coloque a URL e a anon key do projeto (Settings > API).
2. Publique a pasta `web` no GitHub Pages (repositório novo, Settings > Pages).
3. Em cada navegador, deixe uma aba fixa com o painel filtrado pelo cliente daquele navegador, por exemplo `.../index.html?cliente=Lucas`. A visão geral é o painel sem `?cliente=`.

## 4. Extensão (nos 4 navegadores)

1. Abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `extensao`.
2. Clique no ícone da extensão, cole a URL e a anon key, entre com o login do vendedor e escolha o cliente daquele navegador.
3. Recarregue o WhatsApp Web ou o Direct. O painel aparece no canto inferior direito.

| Navegador | Cliente | Canais |
|---|---|---|
| 1 | Lucas Sousa | WhatsApp e Instagram |
| 2 | Felipe Zidane | Instagram |
| 3 | Dr Fernandes | WhatsApp |
| 4 | Suzanna Lima | WhatsApp |

Use o WhatsApp Web no navegador, não o aplicativo do WhatsApp para Windows.

## Como funciona no dia

1. **Ao abrir cada conversa**, a extensão lê o texto da tela e grava na plataforma (sem gastar IA). Mensagens novas na conversa aberta são gravadas a cada 4 segundos.
2. **No começo de cada bloco**, o vendedor toca em **Fazer ronda**. A IA analisa só as conversas com movimento desde a última ronda, usando o resumo de cada lead e as mensagens novas, e gera as tarefas do bloco com o rascunho pronto.
3. **Na fila Próximo passo**, cada tarefa tem o rascunho, o botão para abrir a conversa com o texto e os botões Feita, Pular e de eventos (ligou, agendou, compareceu, faltou, pagou, retomar, perdido). Dentro do WhatsApp Web e do Direct, o mesmo aparece no painel da extensão, com **Inserir rascunho**.
4. **Os alertas** (lead esperando resposta, retomada vencida, follow-up vencido) são só regras de horário e não usam IA.
5. **O Diário** se monta sozinho com mensagens, tarefas, eventos e rondas. O vendedor só registra o que o sistema não vê, por texto ou ditado.
6. **No fim do dia**, em **Fechar o dia**, o sistema gera o relatório diário e os registros prontos para o CRM de cada cliente. O vendedor revisa, copia e confirma.

## Biblioteca de estratégia (Luan)

Na aba **Biblioteca**, por cliente: persona, tom de voz, como registrar no CRM, etapas do funil (com prazo de follow-up) e os modelos (regras, abordagens, follow-ups, objeções, confirmações, reativação). Cada edição de modelo guarda a versão anterior. A IA segue a biblioteca à risca e não inventa oferta, preço ou condição.

## Limites desta versão

- A leitura depende do layout do WhatsApp Web e do Instagram. Se a Meta mudar a página, a extensão pode parar de ler até ser ajustada.
- Áudios entram como `[áudio]`, sem transcrição.
- No Instagram, quem falou é identificado pela posição da mensagem na tela (direita = vendedor).
- Só entram na análise as conversas que o vendedor abriu.
