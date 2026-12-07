begin;

-- Repair pending assignments from earlier clients (notably cleanup after cooking).
-- Work history and the cook recorded on completed batches keep their attribution.
create function bytovka.solo_doc(state jsonb, person uuid) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare items jsonb;
begin
  if jsonb_typeof(state->'tasks') = 'array' then
    select coalesce(jsonb_agg(case
      when t->>'done' = 'false' then
        (case
          when t ? 'capable' and not coalesce(t->'capable' ? person::text, false)
            then t - 'capable'
          else t
        end) || jsonb_build_object('owner', person, 'assigned', '')
      else t
    end order by n), '[]'::jsonb) into items
    from jsonb_array_elements(state->'tasks') with ordinality as tasks(t,n);
    state := jsonb_set(state, '{tasks}', items);
  end if;
  if jsonb_typeof(state->'slots') = 'array' then
    select coalesce(jsonb_agg(case
      when s->>'cooked' = 'false' then s || jsonb_build_object('cook', person)
      else s
    end order by n), '[]'::jsonb) into items
    from jsonb_array_elements(state->'slots') with ordinality as slots(s,n);
    state := jsonb_set(state, '{slots}', items);
  end if;
  return state;
end $$;

-- Older installed PWAs can still write the previous document format.
create function bytovka.solo_before_save() returns trigger
language plpgsql set search_path = '' as $$
declare people uuid[];
begin
  select array_agg(id) into people from bytovka.members where home_id = new.id;
  if cardinality(people) = 1 then
    new.doc := bytovka.solo_doc(new.doc, people[1]);
  end if;
  return new;
end $$;

with solo as (
  select home_id, (array_agg(id))[1] as person from bytovka.members
  group by home_id having count(*) = 1
), changes as materialized (
  select h.id, bytovka.solo_doc(h.doc, solo.person) as doc
  from bytovka.homes h join solo on solo.home_id = h.id for update of h
)
update bytovka.homes h set doc = c.doc, revision = revision + 1
from changes c where h.id = c.id and h.doc is distinct from c.doc;

create trigger solo_before_save before update of doc on bytovka.homes
for each row execute function bytovka.solo_before_save();

-- Adding a second participant invalidates task editors still showing solo defaults.
create function bytovka.member_joined() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from bytovka.members where home_id = new.home_id and id <> new.id) then
    update bytovka.homes set revision = revision + 1 where id = new.home_id;
  end if;
  return new;
end $$;
create trigger member_joined after insert on bytovka.members
for each row execute function bytovka.member_joined();

revoke all on function bytovka.solo_doc(jsonb,uuid), bytovka.solo_before_save(), bytovka.member_joined()
from public, anon, authenticated;
commit;
