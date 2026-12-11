# Trabalho IV — Login em Duas Etapas (2FA) com Hexagonal, Zod, CQRS e Redis

Projeto evoluído a partir de `Aula09/cadastro/` para implementar autenticação com **login em duas etapas (2FA)** usando **bcrypt**, **validação de borda com Zod**, **CQRS simples** (portas separadas de escrita e leitura) e **Redis** com TTL (`SET ... EX`), consumo atômico (`GETDEL`) e contador de tentativas (`INCR`).

---

## Como rodar

```bash
cd Aula09/cadastro
cp .env.example .env
npm install

# Sobe o Redis em segundo plano (localhost:6379)
docker compose up -d

# Acompanhar os comandos Redis em tempo real (opcional)
docker compose exec redis redis-cli monitor

# Iniciar API (http://localhost:3009)
npm run dev

# Rodar suíte automatizada (sem Redis, sem rede, sem relógio real)
npm test

# Demonstrar concorrência contra o Redis real (com Docker rodando)
npm run concorrencia
```

As requisições prontas para testar o fluxo completo estão em [`test.http`](test.http).

---

## A API

| Método | Rota | Corpo / Query / Header | Respostas |
| --- | --- | --- | --- |
| POST | `/users` | `{ name, email, password }` | `201` `{ name, email, verified }` · `400` (Zod ou domínio) · `409` e-mail duplicado |
| POST | `/users/verify` | `{ email, code }` | `200` · `400` · `404` · `409` |
| GET | `/users` | `?verified=true\|false&page=1&pageSize=10` | `200` `Page<UserSummary>` · `400` |
| POST | `/auth/login` | `{ email, password }` | `200` `{ challengeId, expiresIn }` · `400` · `401` (mensagem uniforme) |
| POST | `/auth/2fa/verify` | `{ challengeId, code }` | `200` `{ token, expiresIn }` · `400` · `401` · `429` (6ª tentativa) |
| GET | `/me` | Header `Authorization: Bearer <token>` | `200` `{ name, email }` · `401` |
| GET | `/auth/attempts` | `?email=&status=&page=1&pageSize=10` | `200` `Page<LoginAttemptSummary>` · `400` |

> **Tamanho da senha (`POST /users`):** o schema Zod exige entre **8 e 72 caracteres** — mínimo de 8 para evitar senhas triviais e máximo de 72 bytes porque o algoritmo `bcrypt` trunca entradas maiores que 72 bytes.

---

## Discussão Obrigatória (Registro de Decisões)

### 1. Por que guardar o código de verificação no Redis, e não em uma coluna da tabela de usuários? O que o TTL faz por vocês que o banco não faria sozinho?
O código 2FA e o contador de tentativas são dados **efêmeros** de curta duração (60 segundos), não atributos permanentes do usuário. Guardá-los no Redis evita escritas frequentes e colunas temporárias na tabela de usuários. Com o **TTL nativo (`SET ... EX`)**, o próprio Redis expira e remove automaticamente o desafio após 60 segundos, garantindo que códigos vencidos deixem de existir sem depender de jobs periódicos de limpeza ou queries extras no banco relacional.

### 2. Por que consumir o código com `GETDEL` e não com um `GET` seguido de um `DEL`?
Com `GET` seguido de `DEL`, duas requisições simultâneas enviadas com o mesmo código válido podem ler a chave antes que qualquer uma a apague, gerando uma condição de corrida em que ambas recebem um token de sessão (violando o uso único). O comando **`GETDEL` é atômico** no servidor Redis (executa em thread única): na concorrência, a primeira requisição obtém o desafio e o remove instantaneamente; a segunda recebe `null` e é rejeitada com `401`. *(Observação de implementação: como códigos errados não devem destruir o desafio antes das 5 tentativas, lemos com `GET` para conferir o código; em erro incrementamos `INCR`, e apenas quando o código bate chamamos `GETDEL`, garantindo atomicidade contra duplo uso.)*

### 3. Por que a segunda etapa recebe um `challengeId` e não o e-mail do usuário? E por que a primeira etapa deve responder da mesma forma para "e-mail não existe" e "senha errada"?
O `challengeId` é um identificador opaco aleatório que referencia exclusivamente aquela tentativa específica de login, evitando expor o e-mail no corpo de requisições seguintes e permitindo invalidar exatamente aquele desafio após uso ou bloqueio (`429`) sem afetar outros fluxos. Já a resposta idêntica (`401`) na primeira etapa previne **user enumeration**: impede que um atacante descubra quais e-mails possuem conta cadastrada ou verificada no sistema testando endereços diferentes.

### 4. Se o Redis cair, o login deve falhar fechado ou falhar aberto? Compare com o exercício 2 da Aula 10.
Deve **falhar fechado** (nenhum usuário consegue completar o login sem o segundo fator, retornando `500` genérico). Na Aula 10, o Redis era apenas cache de leitura de catálogo: quando ele caía, era seguro degradar para o banco principal. Aqui, o Redis armazena o estado de segurança do 2FA e das sessões: falhar aberto significaria desativar o segundo fator de autenticação e permitir invasões bastando derrubar ou desconectar o Redis.

### 5. "O código tem 6 dígitos numéricos" é formato (Zod) ou regra de negócio (domínio)? E "o código expira em 60 segundos"? E "no máximo 5 tentativas"?
* **"O código tem 6 dígitos numéricos"**: é validação de **formato** (fica no **Zod**, no adaptador HTTP `schemas.ts`), pois filtra entrada malformada na borda antes de tocar o núcleo (`400`).
* **"O código expira em 60 segundos"**: é **regra de negócio** (domínio/caso de uso), pois define a janela de validade do desafio — o tempo de TTL é parametrizado na configuração e aplicado via porta `TwoFactorChallengeStore` / `Clock`.
* **"No máximo 5 tentativas"**: também é **regra de negócio** (caso de uso `VerifyTwoFactor`), responsável por bloquear e invalidar o desafio na 6ª tentativa (`429`).

### 6. Na Aula 10, o cache não era uma porta, mas o lock era. O armazenamento do desafio de 2FA deve ser uma porta? Por quê?
**Sim, deve ser uma porta (`TwoFactorChallengeStore`, assim como `SessionStore` / `SessionQueries`).** Diferente de um cache transparente de leitura, o armazenamento de 2FA faz parte da regra de negócio (sem ele o caso de uso não cria, não conta tentativas nem consome código de uso único) e atrapalharia os testes se estivesse acoplado ao Redis. Atrás de uma porta, os casos de uso são testados em milissegundos com `InMemoryTwoFactorChallengeStore` e um `Clock` falso, sem precisar de Docker ou rede.

---

## Diagrama de Sequência — Fluxo Completo de Login 2FA

```mermaid
sequenceDiagram
  autonumber
  actor C as Cliente HTTP
  participant HTTP as Adaptador HTTP (authRoutes + Zod)
  participant RL as RequestLogin (Command)
  participant V2F as VerifyTwoFactor (Command)
  participant GSU as GetSessionUser (Query)
  participant DB as UserRepo / AttemptRepo (InMemory)
  participant Mail as EmailSender
  participant Redis as Redis (Challenge / Session)

  C->>HTTP: POST /auth/login { email, password }
  HTTP->>HTTP: loginSchema.parse(body)
  HTTP->>RL: execute({ email, password })
  RL->>DB: findByEmail(email) + compare(bcrypt)
  alt Credenciais inválidas ou não verificado
    RL->>DB: save(INVALID_CREDENTIALS)
    RL-->>HTTP: InvalidCredentialsError
    HTTP-->>C: 401 Credenciais inválidas
  else Credenciais válidas
    RL->>Mail: sendLoginCode(user, code)
    RL->>Redis: SET 2fa:challenge:{id} EX 60
    RL->>DB: save(CODE_SENT)
    RL-->>HTTP: { challengeId, expiresIn: 60 }
    HTTP-->>C: 200 OK
  end

  C->>HTTP: POST /auth/2fa/verify { challengeId, code }
  HTTP->>HTTP: verifyTwoFactorSchema.parse(body)
  HTTP->>V2F: execute({ challengeId, code })
  V2F->>Redis: GET 2fa:challenge:{id}
  alt Expirado / inexistente
    V2F->>DB: save(EXPIRED)
    V2F-->>HTTP: InvalidTwoFactorChallengeError
    HTTP-->>C: 401 Código inválido ou expirado
  else Código errado
    V2F->>Redis: INCR 2fa:attempts:{id} (+ EXPIRE)
    alt 6ª tentativa (> MAX_CODE_ATTEMPTS)
      V2F->>Redis: DEL 2fa:challenge:{id}, 2fa:attempts:{id}
      V2F->>DB: save(BLOCKED)
      V2F-->>HTTP: TooManyTwoFactorAttemptsError
      HTTP-->>C: 429 Máximo de tentativas excedido
    else Até 5 tentativas
      V2F->>DB: save(INVALID_CODE)
      HTTP-->>C: 401 Código inválido ou expirado
    end
  else Código correto
    V2F->>Redis: GETDEL 2fa:challenge:{id} (atômico)
    V2F->>Redis: SET session:{token} EX 1800
    V2F->>DB: save(SUCCESS)
    V2F-->>HTTP: { token, expiresIn: 1800 }
    HTTP-->>C: 200 OK
  end

  C->>HTTP: GET /me (Authorization: Bearer token)
  HTTP->>GSU: execute({ token })
  GSU->>Redis: GET session:{token}
  alt Sessão válida
    GSU-->>HTTP: { name, email }
    HTTP-->>C: 200 OK
  else Ausente ou expirada
    HTTP-->>C: 401 Não autorizado
  end
```

---

## Mapa do Projeto

```
src/
├── domain/
│   ├── User.ts                           entidade User (agora com passwordHash e canAuthenticate)
│   └── errors.ts                         erros de domínio (sem status HTTP)
├── application/
│   ├── ports/
│   │   ├── Clock.ts                      relógio (permite FakeClock nos testes)
│   │   ├── CodeGenerator.ts              gerador de código de 6 dígitos
│   │   ├── EmailSender.ts                sendVerificationCode + sendLoginCode
│   │   ├── LoginAttemptQueries.ts        CQRS escrita + leitura do histórico
│   │   ├── PasswordHasher.ts             abstração de hash de senha
│   │   ├── SessionStore.ts               CQRS escrita (SessionStore) + leitura (SessionQueries)
│   │   ├── TokenGenerator.ts             gerador de challengeId e token de sessão
│   │   ├── TwoFactorChallengeStore.ts    armazenamento TTL + consumo atômico de 2FA
│   │   ├── UserQueries.ts                CQRS leitura de usuários
│   │   └── UserRepository.ts             CQRS escrita de usuários
│   ├── commands/                         RegisterUser, VerifyUser, RequestLogin, VerifyTwoFactor
│   └── queries/                          ListUsers, ListLoginAttempts, GetSessionUser
├── adapters/
│   ├── clock/SystemClock.ts
│   ├── code/                             RandomCodeGenerator, CryptoTokenGenerator
│   ├── email/                            ConsoleEmailSender, NodemailerEmailSender
│   ├── http/                             schemas.ts (Zod), userRoutes.ts, authRoutes.ts, errorHandler.ts
│   ├── memory/                           InMemoryDatabase + repositórios, queries, challenge e session em memória
│   ├── password/BcryptPasswordHasher.ts  único arquivo que importa bcryptjs
│   └── redis/                            redisClient.ts, RedisTwoFactorChallengeStore, RedisSessionStore
├── app.ts                                fábrica do Express desacoplada do listen
├── config.ts                             validação do .env com Zod (fail fast)
└── index.ts                              composition root único
```
