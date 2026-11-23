begin;
create schema if not exists bytovka;
revoke all on schema bytovka from public, anon, authenticated;
create extension if not exists pgcrypto with schema extensions;
create table if not exists bytovka.homes (
 id uuid primary key default gen_random_uuid(), doc jsonb not null, revision bigint not null default 0,
 created_at timestamptz not null default now()
);
create table if not exists bytovka.members (
 id uuid primary key default gen_random_uuid(), home_id uuid not null references bytovka.homes(id),
 display_name text not null check(length(display_name) between 1 and 60), recovery_hash bytea unique
);
create table if not exists bytovka.devices (
 user_id uuid primary key references auth.users(id) on delete cascade, member_id uuid not null references bytovka.members(id)
);
create table if not exists bytovka.invites (
 token_hash bytea primary key, home_id uuid references bytovka.homes(id), expires_at timestamptz not null
);
create table if not exists bytovka.push_devices (
 user_id uuid primary key references bytovka.devices(user_id), subscription jsonb not null
);
create table if not exists bytovka.deliveries (
 user_id uuid references bytovka.devices(user_id), notice_key text not null, claimed_at timestamptz not null default now(),
 delivered boolean not null default false, primary key(user_id,notice_key)
);
alter table bytovka.homes enable row level security;
alter table bytovka.members enable row level security;
alter table bytovka.devices enable row level security;
alter table bytovka.invites enable row level security;
alter table bytovka.push_devices enable row level security;
alter table bytovka.deliveries enable row level security;
create or replace function public.bytovka_read() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('home',h.id,'me',m.id,'doc',h.doc,'revision',h.revision,'members',
 (select jsonb_agg(jsonb_build_object('id',p.id,'name',p.display_name) order by p.display_name,p.id) from bytovka.members p where p.home_id=h.id))
 from bytovka.devices d join bytovka.members m on m.id=d.member_id join bytovka.homes h on h.id=m.home_id where d.user_id=auth.uid()
$$;
create or replace function public.bytovka_enter(code text, display_name text, seed jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare family uuid; person uuid; recovery text; invite bytovka.invites%rowtype; existing jsonb;
begin
 if auth.uid() is null then raise exception 'sign_in_required';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,0));
 existing:=public.bytovka_read(); if existing is not null then return existing;end if;
 if length(code) not between 24 and 150 then raise exception 'invalid_code';end if;
 select * into invite from bytovka.invites i where i.token_hash=extensions.digest(code,'sha256') and expires_at>now() for update;
 if found then
   if length(trim(display_name)) not between 1 and 60 then raise exception 'name_required';end if;
   family:=invite.home_id;
   if family is null then
     if jsonb_typeof(seed) is distinct from 'object' or length(seed::text)>100000 then raise exception 'invalid_initial_state';end if;
     insert into bytovka.homes(doc) values(seed) returning id into family;
   end if;
   insert into bytovka.members(home_id,display_name) values(family,trim(display_name)) returning id into person;
   delete from bytovka.invites where token_hash=invite.token_hash;
 else
   select id into person from bytovka.members m where m.recovery_hash=extensions.digest(code,'sha256') for update;
   if person is null then raise exception 'invalid_code';end if;
 end if;
 recovery:=encode(extensions.gen_random_bytes(24),'hex');
 update bytovka.members set recovery_hash=extensions.digest(recovery,'sha256') where id=person;
 insert into bytovka.devices values(auth.uid(),person);
 return public.bytovka_read()||jsonb_build_object('recovery',recovery);
end $$;
create or replace function public.bytovka_invite() returns text language plpgsql security definer set search_path='' as $$
declare family uuid; token text:=encode(extensions.gen_random_bytes(24),'hex');
begin
 select m.home_id into strict family from bytovka.devices d join bytovka.members m on m.id=d.member_id where d.user_id=auth.uid();
 insert into bytovka.invites values(extensions.digest(token,'sha256'),family,now()+interval '3 days');return token;
end $$;
create or replace function public.bytovka_save(expected bigint, updated jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare family uuid;
begin
 select m.home_id into strict family from bytovka.devices d join bytovka.members m on m.id=d.member_id where d.user_id=auth.uid();
 if jsonb_typeof(updated) is distinct from 'object' or octet_length(updated::text)>1500000
 or not(updated ?& array['tasks','recipes','slots','stock','work','extra','approved','tz'])
 or jsonb_typeof(updated->'tasks') is distinct from 'array' then raise exception 'invalid_state';end if;
 update bytovka.homes set doc=updated,revision=revision+1 where id=family and revision=expected;
 if not found then raise exception 'revision_conflict';end if;
 return public.bytovka_read();
end $$;
create or replace function public.bytovka_push_sub(subscription jsonb) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from bytovka.devices where user_id=auth.uid()) then raise exception 'membership_required';end if;
 if subscription is null then delete from bytovka.push_devices where user_id=auth.uid();return;end if;
 if coalesce(subscription->>'endpoint','') !~ '^https://([a-zA-Z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|fcm\.googleapis\.com)/' or length(subscription::text)>6000 or not coalesce((subscription->'keys') ?& array['p256dh','auth'],false) then raise exception 'invalid_subscription';end if;
 insert into bytovka.push_devices values(auth.uid(),subscription) on conflict(user_id) do update set subscription=excluded.subscription;
end $$;
revoke all on function public.bytovka_read(),public.bytovka_enter(text,text,jsonb),public.bytovka_invite(),public.bytovka_save(bigint,jsonb),public.bytovka_push_sub(jsonb) from public,anon;
grant execute on function public.bytovka_read(),public.bytovka_enter(text,text,jsonb),public.bytovka_invite(),public.bytovka_save(bigint,jsonb),public.bytovka_push_sub(jsonb) to authenticated;
commit;
