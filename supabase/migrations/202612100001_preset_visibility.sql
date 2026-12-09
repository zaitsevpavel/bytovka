begin;
alter table bytovka.personal_profiles
  add column show_preset boolean not null default true;

create or replace function public.bytovka_personal() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'lactoseFree', coalesce(p.lactose_free,false), 'preset', p.preset,
    'bankOwner', coalesce(p.bank_owner,false), 'showPreset', coalesce(p.show_preset,true))
  from bytovka.devices d left join bytovka.personal_profiles p on p.member_id=d.member_id
  where d.user_id=auth.uid()
$$;

create function public.bytovka_set_preset_visibility(enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  update bytovka.personal_profiles p set show_preset=enabled
  from bytovka.devices d
  where d.user_id=auth.uid() and d.member_id=p.member_id and p.preset is not null;
  if not found then raise exception 'preset_unavailable'; end if;
end $$;
revoke all on function public.bytovka_set_preset_visibility(boolean) from public, anon;
grant execute on function public.bytovka_set_preset_visibility(boolean) to authenticated;
notify pgrst,'reload schema';
commit;
