begin;

alter table bytovka.devices add column label text check (length(label) between 1 and 60);
alter table bytovka.devices add column added_at timestamptz;
alter table bytovka.devices alter column added_at set default now();
alter table bytovka.invites add column id uuid not null default gen_random_uuid() unique;
alter table bytovka.invites add column issued_by uuid references bytovka.devices(user_id) on delete cascade;
alter table bytovka.invites alter column issued_by set default auth.uid();

create function public.bytovka_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'devices', (select jsonb_agg(jsonb_build_object(
      'id', d.user_id, 'label', d.label, 'current', d.user_id = auth.uid(), 'added', d.added_at
    ) order by (d.user_id = auth.uid()) desc, d.added_at nulls last, d.user_id)
    from bytovka.devices d where d.member_id = member.id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'expires', i.expires_at)
      order by i.expires_at desc), '[]'::jsonb) from bytovka.invites i
      where i.home_id = member.home_id and i.expires_at > now())
  ) from bytovka.devices current_device join bytovka.members member on member.id = current_device.member_id
  where current_device.user_id = auth.uid()
$$;

create function public.bytovka_name_device(device_label text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update bytovka.devices set label = nullif(trim(device_label), '') where user_id = auth.uid();
  if not found then raise exception 'membership_required'; end if;
end $$;

create function public.bytovka_cancel_invite(invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare family uuid;
begin
  select m.home_id into strict family from bytovka.devices d join bytovka.members m on m.id = d.member_id
  where d.user_id = auth.uid();
  delete from bytovka.invites where id = invite_id and home_id = family;
end $$;

create function public.bytovka_recovery() returns text
language plpgsql security definer set search_path = '' as $$
declare code text := encode(extensions.gen_random_bytes(24), 'hex'); person uuid;
begin
  select m.id into strict person from bytovka.devices d join bytovka.members m on m.id = d.member_id
    where d.user_id = auth.uid() for update of m;
  if not exists (select 1 from bytovka.devices where user_id = auth.uid() and member_id = person) then
    raise exception 'membership_required';
  end if;
  update bytovka.members set recovery_hash = extensions.digest(code, 'sha256') where id = person;
  return code;
end $$;

create function public.bytovka_revoke_device(device_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare person uuid;
begin
  if device_id = auth.uid() then raise exception 'current_device'; end if;
  select m.id into strict person from bytovka.devices d join bytovka.members m on m.id = d.member_id
    where d.user_id = auth.uid() for update of m;
  -- Recheck after the member-row lock to serialize concurrent removals from the same profile.
  if not exists (select 1 from bytovka.devices where user_id = auth.uid() and member_id = person) then
    raise exception 'membership_required';
  end if;
  perform 1 from bytovka.devices where user_id = device_id and member_id = person for update;
  if not found then return; end if;
  delete from bytovka.deliveries where user_id = device_id;
  delete from bytovka.push_devices where user_id = device_id;
  delete from bytovka.devices where user_id = device_id;
  update bytovka.members set recovery_hash = null where id = person;
end $$;

revoke all on function public.bytovka_access(), public.bytovka_name_device(text),
  public.bytovka_cancel_invite(uuid), public.bytovka_recovery(), public.bytovka_revoke_device(uuid)
  from public, anon;
grant execute on function public.bytovka_access(), public.bytovka_name_device(text),
  public.bytovka_cancel_invite(uuid), public.bytovka_recovery(), public.bytovka_revoke_device(uuid)
  to authenticated;
notify pgrst,'reload schema';
commit;
