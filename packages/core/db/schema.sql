-- Warhol schema. Idempotent: safe to run again.

create table if not exists users (
  id            text primary key,                 -- usr_...
  login_kind    text not null,                    -- 'solana' | 'evm' (wallet sign-in, evm id lowercase) | 'privy'
  login_id      text not null,                    -- the wallet address or provider subject
  created_at    timestamptz not null default now(),
  unique (login_kind, login_id)
);

-- One Warhol wallet per user. The secret key is encrypted with WALLET_MASTER_KEY.
create table if not exists wallets (
  user_id       text primary key references users(id) on delete cascade,
  address       text not null unique,
  secret_enc    text not null,                    -- base64(iv | tag | ciphertext)
  signer        text not null default 'keystore', -- 'keystore' | 'privy'
  phoenix_registered boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists limits (
  user_id       text primary key references users(id) on delete cascade,
  per_action_usd numeric not null default 200,
  per_day_usd    numeric not null default 500,
  max_leverage   numeric not null default 5,
  paused         boolean not null default false,
  updated_at     timestamptz not null default now()
);

-- Withdraw destinations. Only ever written from the signed-in website or the card, never from model text.
create table if not exists saved_addresses (
  id            text primary key,
  user_id       text not null references users(id) on delete cascade,
  label         text not null,
  address       text not null,
  created_at    timestamptz not null default now(),
  unique (user_id, address)
);

create table if not exists intents (
  id            text primary key,                 -- int_...
  user_id       text not null references users(id) on delete cascade,
  kind          text not null,                    -- 'perp_open' | 'perp_close' | 'withdraw'
  params        jsonb not null,
  quote         jsonb,
  usd           numeric not null default 0,
  status        text not null,                    -- needs_confirmation | blocked | signed | filling | done | failed | rejected | expired
  reason        text,
  confirm_hash  text,                             -- sha256 of the one-time confirm token
  agent         text,
  signature     text,
  error         text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  updated_at    timestamptz not null default now()
);
create index if not exists intents_user_created on intents (user_id, created_at desc);

-- OAuth 2.1 authorization server for the MCP connector.
create table if not exists oauth_clients (
  client_id     text primary key,
  name          text,
  redirect_uris jsonb not null,
  created_at    timestamptz not null default now()
);

create table if not exists oauth_codes (
  code_hash     text primary key,
  client_id     text not null,
  user_id       text not null references users(id) on delete cascade,
  redirect_uri  text not null,
  code_challenge text not null,
  scope         text,
  resource      text,
  expires_at    timestamptz not null,
  used          boolean not null default false
);

create table if not exists oauth_refresh (
  token_hash    text primary key,
  client_id     text not null,
  user_id       text not null references users(id) on delete cascade,
  scope         text,
  expires_at    timestamptz not null,
  revoked       boolean not null default false,
  created_at    timestamptz not null default now()
);

-- Which AI apps are connected, for the website's "Agents" list.
create table if not exists agent_links (
  user_id       text not null references users(id) on delete cascade,
  client_id     text not null,
  client_name   text,
  last_used_at  timestamptz not null default now(),
  primary key (user_id, client_id)
);

create table if not exists auth_nonces (
  nonce         text primary key,
  expires_at    timestamptz not null
);

-- Reusable Relay deposit addresses: any-chain money in, SOL out to the user's Warhol wallet.
create table if not exists deposit_routes (
  user_id       text not null references users(id) on delete cascade,
  kind          text not null,                    -- 'evm'
  address       text not null,
  request_id    text,
  created_at    timestamptz not null default now(),
  primary key (user_id, kind)
);

-- Coins launched from Warhol. Metadata is served by Warhol at /api/token-meta/<id>.
create table if not exists launches (
  id            text primary key,
  user_id       text not null references users(id) on delete cascade,
  mint          text unique,
  name          text not null,
  symbol        text not null,
  description   text,
  image         text not null,
  twitter       text,
  telegram      text,
  website       text,
  signature     text,
  created_at    timestamptz not null default now()
);

-- A readable name for the account (email for Privy logins).
alter table users add column if not exists label text;
alter table users add column if not exists avatar_url text;
alter table users add column if not exists display_name text;

-- Wallet value over time, for the Home chart. One row at most per user per hour.
create table if not exists snapshots (
  user_id   text not null references users(id) on delete cascade,
  at        timestamptz not null default now(),
  total_usd numeric not null,
  primary key (user_id, at)
);

-- Which protocols the user lets their AI use (Apps page). Missing key = on.
alter table limits add column if not exists apps jsonb not null default '{}'::jsonb;

-- Gas tank rent top-ups (lamports sent to a user's wallet inside one of their transactions).
create table if not exists gas_topups (
  id         bigserial primary key,
  user_id    text not null references users(id) on delete cascade,
  lamports   bigint not null,
  signature  text,
  at         timestamptz not null default now()
);
create index if not exists gas_topups_user on gas_topups (user_id, at);

-- What the gas tank fronted for each user (+lamports) and what they paid back (-lamports, with the USD taken).
create table if not exists gas_ledger (
  id         bigserial primary key,
  user_id    text not null references users(id) on delete cascade,
  lamports   bigint not null,
  kind       text not null,                       -- 'spent' | 'repaid'
  usd        numeric,
  signature  text,
  at         timestamptz not null default now()
);
create index if not exists gas_ledger_user on gas_ledger (user_id);

-- automations: a strategy the user approved once; each round is a normal intent (agent 'Warhol automation')
create table if not exists automations (
  id           text primary key,                 -- aut_...
  user_id      text not null references users(id) on delete cascade,
  intent_id    text,                             -- the card that approved it
  label        text not null,
  action       jsonb not null,                   -- {kind: perp_open|perp_close|lend, ...}
  every_sec    integer,                          -- null = price trigger only
  times        integer not null,
  trigger      jsonb,                            -- {coin, op: above|below, price}
  status       text not null,                    -- active | paused | done | cancelled
  runs         integer not null default 0,
  fails        integer not null default 0,
  spent_usd    numeric not null default 0,
  next_run_at  timestamptz not null,
  last_run_at  timestamptz,
  checked_at   timestamptz,
  last_price   numeric,
  last_result  jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists automations_due on automations (status, next_run_at);
create index if not exists automations_user on automations (user_id, created_at desc);

-- coin images Warhol keeps for launches (512x512 PNG), so a coin's picture never depends on someone else's host
create table if not exists coin_images (
  id          text primary key,
  user_id     text not null,
  source      text,
  bytes       bytea not null,
  created_at  timestamptz not null default now()
);

-- Every Warhol tool call (Agent POV scores read this). Args are the tool input; coins are the tickers it touched.
create table if not exists tool_calls (
  id      bigserial primary key,
  user_id text not null references users(id) on delete cascade,
  tool    text not null,
  args    jsonb,
  coins   text[] not null default '{}',
  ok      boolean not null default true,
  at      timestamptz not null default now()
);
create index if not exists tool_calls_user_at on tool_calls (user_id, at);
create index if not exists tool_calls_tool_at on tool_calls (tool, at);

-- Agent POV cards as made, so a shared link shows the same card.
create table if not exists pov_cards (
  id         text primary key,
  user_id    text not null references users(id) on delete cascade,
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists pov_cards_user on pov_cards (user_id, created_at);

-- every request to the API, counted per day and kind (mcp, api, oauth, other), for the traction page
create table if not exists api_hits (
  day   date   not null,
  route text   not null,
  n     bigint not null default 0,
  primary key (day, route)
);

-- calls Warhol makes to outside services (World, Phoenix, Jupiter, Solana RPC, …), per day, for the traction page
create table if not exists service_calls (
  day     date   not null,
  service text   not null,
  n       bigint not null default 0,
  primary key (day, service)
);

-- EVM rails (chain abstraction phase 1): one secp256k1 key per user, made and sealed by the signer, used on every EVM
-- chain in packages/core/src/chains/registry.ts. Gas the EVM tanks send is logged per chain, in wei, with its USD value.
alter table wallets add column if not exists evm_address text unique;
alter table wallets add column if not exists evm_secret_enc text;
alter table gas_ledger add column if not exists chain text not null default 'solana';
alter table gas_ledger add column if not exists wei numeric;

-- Points (13 Dec 2026): computed from intents and tool_calls; these hold only what cannot be derived.
create table if not exists ref_codes (
  user_id text primary key references users(id) on delete cascade,
  code    text not null unique
);
create table if not exists referrals (
  user_id     text primary key references users(id) on delete cascade,  -- the new user
  referrer_id text not null references users(id) on delete cascade,
  code        text not null,
  at          timestamptz not null default now()
);
create index if not exists referrals_referrer on referrals (referrer_id);
create table if not exists points_bonus (                                  -- campaign grants (KOL pushes), by hand
  id      bigserial primary key,
  user_id text not null references users(id) on delete cascade,
  points  numeric not null,
  reason  text not null,
  at      timestamptz not null default now()
);

create table if not exists key_exports (                                   -- each time a user showed their own private key
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  which text not null check (which in ('solana', 'evm')),
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index if not exists key_exports_user on key_exports (user_id, created_at desc);

-- what the user prefers, so the AI suggests the right things: chains they use, whether other chains are welcome,
-- how much risk they take (14 Dec 2026)
alter table limits add column if not exists prefs jsonb not null default '{}'::jsonb;

-- Probable (15 Dec 2026): the user's Probable API key, secret and passphrase (Probable shows the secret once), sealed
-- with PROBABLE_CREDS_KEY (or WALLET_MASTER_KEY where the process has it). Empty: Warhol makes a fresh key on the next bet.
alter table wallets add column if not exists probable_creds_enc text;

-- Aster (15 Dec 2026): the user's Aster agent key (trade-only API wallet their main key approved, never withdraw) and
-- its expiry/referral state, as sealed JSON with ASTER_AGENT_KEY (or WALLET_MASTER_KEY where the process has it).
-- Empty: the next confirmed Aster card makes and approves a fresh agent.
alter table wallets add column if not exists aster_agent_enc text;
