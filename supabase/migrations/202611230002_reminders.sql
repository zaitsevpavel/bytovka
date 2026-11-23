begin;
-- Workers may claim a device/task notification only once per deadline and recipient.
create or replace function public.bytovka_due() returns table(device uuid, notice text, subscription jsonb, task text, title text, kind text)
language sql security definer set search_path='' as $$
 with candidates as (
  select p.user_id,p.subscription,t.item,
    s.local_at,(t.item->>'date')::date + (t.item->>'time')::time as due,
    nullif(t.item->>'soft','')::date as soft
  from bytovka.push_devices p join bytovka.devices d on d.user_id=p.user_id
  join bytovka.members m on m.id=d.member_id join bytovka.homes h on h.id=m.home_id
  cross join lateral jsonb_array_elements(h.doc->'tasks') t(item)
  cross join lateral (select now() at time zone (h.doc->>'tz') as local_at) s
  where (t.item->>'done')::boolean=false and coalesce(nullif(t.item->>'assigned',''),t.item->>'owner')=m.id::text
  and extract(hour from s.local_at)>=coalesce((h.doc->>'quietStart')::int,8)
  and extract(hour from s.local_at)<coalesce((h.doc->>'quietEnd')::int,22)
 ), notices as (
  select *,case when local_at>=due then 'overdue' when local_at>=due-interval '30 minutes' then 'due' when soft is not null and local_at>=soft+time '10:00' then 'soft' end as reason from candidates
 ), wanted as (
  select *,concat_ws('/',item->>'id',due::text,reason) as notice_key from notices n where reason is not null
  and not exists(select 1 from bytovka.deliveries v where v.user_id=n.user_id and v.notice_key=concat_ws('/',item->>'id',due::text,reason) and (v.delivered or v.claimed_at>now()-interval '5 minutes'))
  order by due limit 50
 ), claimed as (
  insert into bytovka.deliveries(user_id,notice_key) select user_id,notice_key from wanted
  on conflict(user_id,notice_key) do update set claimed_at=now() where not bytovka.deliveries.delivered and bytovka.deliveries.claimed_at<=now()-interval '5 minutes'
  returning user_id,notice_key
 )
 select w.user_id,w.notice_key,w.subscription,w.item->>'id',w.item->>'title',w.reason from wanted w join claimed using(user_id,notice_key)
$$;
create or replace function public.bytovka_delivered(device uuid,notice text,outcome text) returns void language plpgsql security definer set search_path='' as $$
begin
 if outcome='gone' then delete from bytovka.push_devices where user_id=device;
 elsif outcome='sent' then update bytovka.deliveries set delivered=true where user_id=device and notice_key=notice;
 end if;
end $$;
create or replace function bytovka.advance() returns void language plpgsql security definer set search_path='' as $$
declare h record; zone text; at_home timestamp; task jsonb; list jsonb; old_date date; next_date date; schedule text; changed boolean;
begin
 for h in select id,doc from bytovka.homes where jsonb_array_length(doc->'tasks')>0 for update skip locked loop
  zone:=h.doc->>'tz';at_home:=now() at time zone zone;list:='[]'::jsonb;changed:=false;
  for task in select value from jsonb_array_elements(h.doc->'tasks') loop
   schedule:=task->>'repeat';
   if not (task->>'done')::boolean and task->>'priority'='По возможности' and schedule in ('daily','weekly','biweekly','monthly') then
    old_date:=(task->>'date')::date;
    while old_date+(task->>'time')::time<=at_home loop
     next_date:=case schedule when 'daily' then old_date+1 when 'weekly' then old_date+7 when 'biweekly' then old_date+14 else (old_date+interval '1 month')::date end;
     task:=task||jsonb_build_object('date',next_date,'skip',coalesce((task->>'skip')::int,0)+1,'assigned','','soft',case when nullif(task->>'soft','') is null then '' else ((task->>'soft')::date+ (next_date-old_date))::text end);
     old_date:=next_date;changed:=true;
    end loop;
   end if;
   list:=list||jsonb_build_array(task);
  end loop;
  if changed then update bytovka.homes set doc=jsonb_set(doc,'{tasks}',list), revision=revision+1 where id=h.id;end if;
 end loop;
end $$;
revoke all on function public.bytovka_due(),public.bytovka_delivered(uuid,text,text),bytovka.advance() from public,anon,authenticated;
grant execute on function public.bytovka_due(),public.bytovka_delivered(uuid,text,text) to service_role;
commit;
