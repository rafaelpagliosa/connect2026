# CONNECT — O que fazer se houver um incidente de segurança

Plano curto para vazamento de dados, invasão ou uso indevido do app.
Base: LGPD (art. 48) e Resolução CD/ANPD nº 15/2024 (comunicação de incidente).

> Atualize os contatos desta página assim que existir empresa (CNPJ) e e-mail oficial.

---

## O que conta como incidente

Qualquer coisa que exponha, altere, apague ou deixe alguém acessar dados que não deveria. Exemplos:

- dados de usuários aparecendo para quem não devia (e-mail, CPF, data de nascimento, mensagens privadas);
- alguém conseguindo entrar no painel `/adm` ou na conta de um artista sem permissão;
- chave secreta do Supabase (service_role) ou senha do banco publicada (GitHub, print, grupo);
- conteúdo apagado ou alterado em massa sem explicação;
- spam ou robô derrubando o app.

---

## Passo a passo

### 1. Conter (na hora, mesmo sem ter certeza)

| Situação | O que fazer |
|---|---|
| Chave ou senha vazada | No Supabase: **Project Settings → API → gerar novas chaves** e **Database → resetar a senha**. Atualizar o app com a chave nova. |
| Conta invadida (admin ou artista) | Supabase **Authentication → Users**: sair de todas as sessões e trocar a senha. No `/adm`: banir se for usuário. |
| Usuário abusando | `/adm` → **Banir**. Apagar o conteúdo na aba **Moderação** ou **Denúncias**. |
| Regra do banco aberta | Corrigir a regra (RLS) e rodar de novo o script. Conferir em **Advisors → Security Advisor**. |
| Ataque derrubando o app | Supabase **Authentication → Rate Limits**: baixar os limites. Ligar o captcha (ver abaixo). |

### 2. Registrar (no mesmo dia)

Anote num documento e guarde, mesmo que o incidente seja pequeno. A ANPD pode pedir esse registro.

- quando começou e quando foi descoberto;
- o que aconteceu e como foi descoberto;
- quais dados foram afetados e de quantas pessoas (estimativa);
- o que já foi feito para conter;
- prints e logs: Supabase **Logs** e o **Registro** do `/adm`.

### 3. Avaliar se precisa comunicar

Comunique a ANPD e os usuários **se o incidente puder causar risco ou dano relevante** às pessoas.
A regra considera relevante principalmente quando envolve:

- dados sensíveis, dados de crianças/adolescentes, dados financeiros, de autenticação (senhas) ou protegidos por sigilo;
- muitas pessoas afetadas;
- risco de golpe, discriminação, perda financeira ou constrangimento.

No CONNECT, **CPF e endereço dos artistas**, **e-mails** e **mensagens privadas** são os dados que mais pesam.

Se ficar em dúvida, comunique: comunicar à toa não gera multa, deixar de comunicar pode gerar.

### 4. Comunicar (prazo: 3 dias úteis)

O prazo conta a partir de quando você **soube** que o incidente atinge dados pessoais.

**À ANPD:** formulário de comunicação de incidente no site da ANPD (gov.br/anpd). Informe:
- o que aconteceu, quando e quais dados;
- quantas pessoas foram afetadas;
- os riscos para elas;
- o que foi feito e o que será feito;
- quem é o responsável e o contato.

Se ainda não souber tudo, mande o que tiver e complete depois.

**Aos usuários afetados:** e-mail e/ou aviso no app, em linguagem simples:
- o que aconteceu e quais dados dele foram atingidos;
- o que ele deve fazer (ex.: trocar a senha, desconfiar de mensagens pedindo dados);
- o que foi feito para resolver;
- um contato para dúvidas.

### 5. Corrigir e aprender (em até 1 semana)

- corrigir a causa (não só o sintoma);
- conferir se não sobrou outra brecha parecida;
- anotar no registro o que mudou para não acontecer de novo.

---

## Onde olhar

| O quê | Onde |
|---|---|
| Logs de acesso e erros | Supabase → **Logs** (API, Auth, Database) |
| Ações dos administradores | App → `/adm` → **Registro** |
| Regras abertas | Supabase → **Advisors → Security Advisor** |
| Usuários e sessões | Supabase → **Authentication → Users** |
| Chaves | Supabase → **Project Settings → API** |

## Prevenção que já existe no app

- regras de acesso (RLS) em todas as tabelas; chave secreta nunca no app;
- limite de envios por pessoa no banco (anti-spam);
- banimento, filtro de palavras, denúncias e registro de ações no `/adm`;
- dados sensíveis (CPF, nascimento) em tabelas que só o dono lê.

## Contatos

| Papel | Nome | Contato |
|---|---|---|
| Responsável pelos dados (controlador) | _preencher_ | _preencher_ |
| Encarregado (DPO) | _preencher_ | _preencher_ |
| Suporte do Supabase | — | supabase.com/support |
