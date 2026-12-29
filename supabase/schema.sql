create extension if not exists pgcrypto;

create table if not exists public.family_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  birth_date date not null,
  password_salt text not null,
  password_hash text not null,
  role text not null default 'member' check (role in ('member', 'admin')),
  credits numeric(14,2) not null default 0 check (credits >= 0),
  created_at timestamptz not null default now()
);

alter table public.family_users add column if not exists cpf_hash text;
alter table public.family_users add column if not exists cpf_display text not null default '';
alter table public.family_users add column if not exists account_id text;
with missing_ids as (
  select id, row_number() over (order by created_at, id) as row_num
  from public.family_users where account_id is null or account_id = ''
)
update public.family_users u
set account_id = lpad((10000000 + missing_ids.row_num)::text, 8, '0')
from missing_ids where u.id = missing_ids.id;
create unique index if not exists family_users_account_id_unique on public.family_users(account_id);
alter table public.family_users alter column account_id set not null;
alter table public.family_users add column if not exists phone text not null default '';
create unique index if not exists family_users_cpf_hash_unique on public.family_users(cpf_hash) where cpf_hash is not null and cpf_hash <> '';
alter table public.family_users add column if not exists display_name text not null default '';
alter table public.family_users add column if not exists demo_bet_limit bigint not null default 0;
alter table public.family_users add column if not exists limits_updated_at timestamptz;
alter table public.family_users add column if not exists is_banned boolean not null default false;
alter table public.family_users add column if not exists banned_until timestamptz;
alter table public.family_users add column if not exists ban_reason text not null default '';
alter table public.family_users alter column credits type numeric(14,2) using credits::numeric(14,2);

create table if not exists public.family_sessions (
  token_hash text primary key,
  user_id uuid not null references public.family_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists family_sessions_user_idx on public.family_sessions(user_id);

create table if not exists public.demo_settings (
  id text primary key,
  banner_image text not null default '',
  banner_title text not null default 'Grandes jogos. Em destaque.',
  ticker_text text not null default '',
  mission_title text not null default '',
  mission_text text not null default '',
  xip_key text not null default ''
);
alter table public.demo_settings add column if not exists banner_images text not null default '[]';
alter table public.demo_settings add column if not exists footer_png1 text not null default '';
alter table public.demo_settings add column if not exists footer_png2 text not null default '';
alter table public.demo_settings add column if not exists footer_png3 text not null default '';
insert into public.demo_settings (id) values ('main') on conflict (id) do nothing;

create table if not exists public.support_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.family_users(id) on delete cascade,
  email text not null,
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_created_idx on public.support_messages(created_at desc);

create table if not exists public.credit_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.family_users(id) on delete cascade,
  admin_id uuid references public.family_users(id),
  amount numeric(14,2) not null check (amount > 0),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists credit_ledger_user_idx on public.credit_ledger(user_id, created_at desc);
alter table public.credit_ledger alter column admin_id drop not null;
alter table public.credit_ledger alter column amount type numeric(14,2) using amount::numeric(14,2);

-- O navegador não acessa as tabelas. Apenas a API usa a chave service_role no servidor.
alter table public.family_users enable row level security;
alter table public.family_sessions enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.demo_settings enable row level security;
alter table public.support_messages enable row level security;
revoke all on table public.family_users, public.family_sessions, public.credit_ledger, public.demo_settings, public.support_messages from anon, authenticated;
grant select, insert, update, delete on table public.family_users, public.family_sessions, public.credit_ledger, public.demo_settings, public.support_messages to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Um único administrador para o protótipo familiar.
create unique index if not exists family_single_admin_idx on public.family_users (role) where role = 'admin';

-- Só a API usa a chave service role do Supabase. O RPC valida novamente o papel admin.
drop function if exists public.admin_add_demo_credits(uuid, uuid, bigint, text);
create or replace function public.admin_add_demo_credits(
  p_admin_id uuid,
  p_user_id uuid,
  p_amount numeric,
  p_note text default ''
) returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare new_balance numeric(14,2);
begin
  if not exists (select 1 from family_users where id = p_admin_id and role = 'admin') then
    raise exception 'admin_only';
  end if;
  if p_amount < 1 or p_amount > 1000000 then
    raise exception 'invalid_amount';
  end if;
  update family_users set credits = credits + p_amount where id = p_user_id returning credits into new_balance;
  if new_balance is null then
    raise exception 'user_not_found';
  end if;
  insert into credit_ledger(user_id, admin_id, amount, note)
  values (p_user_id, p_admin_id, p_amount, left(coalesce(p_note, ''), 160));
  return new_balance;
end;
$$;
revoke all on function public.admin_add_demo_credits(uuid, uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.admin_add_demo_credits(uuid, uuid, numeric, text) to service_role;

-- Use no painel SQL do Supabase, substituindo o usuário pelo nome escolhido:
-- update public.family_users set role = 'admin' where username = 'seu_usuario';
