begin;
alter table public.tasks add column push_preview boolean not null default false;
grant update(push_preview) on public.tasks to authenticated;
create or replace function public.mlp_restore_backup(payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  tables constant text[]:=array['goals','tasks','events','diary_entries','habits','habit_logs'];
  t text; cols text[]; col text; r jsonb; doc jsonb; defaults jsonb;
  phase integer; total integer:=0; added integer; skipped integer;
  source_id uuid; target_id uuid; derived_id uuid; linked_id uuid; inserted_id uuid;
  goal_map jsonb:='{}'; habit_map jsonb:='{}'; result jsonb:='{}';
  column_list text; number_value numeric;
begin
  if auth.uid() is null or not coalesce(public.mlp_check_access(),false) then
    raise exception using errcode='42501',message='Verified Google account required';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>10485760
     or payload->>'format' is distinct from 'my-life-planner/v1'
     or jsonb_typeof(payload->'exported_at') is distinct from 'string'
     or payload->>'exported_at' !~ '^\d{4}-\d{2}-\d{2}T'
     or jsonb_typeof(payload->'data') is distinct from 'object' then
    raise exception using errcode='22023',message='Invalid backup format or size';
  end if;
  perform (payload->>'exported_at')::timestamptz;
  if exists(select 1 from jsonb_object_keys(payload) k where k<>all(array['format','exported_at','data']))
     or exists(select 1 from jsonb_object_keys(payload->'data') k where k<>all(tables)) then
    raise exception using errcode='22023',message='Unexpected backup fields';
  end if;
  -- Validate every table and reference before starting inserts. SQL casts and
  -- existing table constraints provide a second, transactional validation layer.
  for phase in 1..2 loop
    foreach t in array tables loop
      cols:=case t
        when 'goals' then array['id','title','category','description','start_date','target_date','progress_mode','progress']
        when 'tasks' then array['id','title','due_date','priority','priority_order','status','goal_id','notes','push_preview']
        when 'events' then array['id','title','event_date','event_time','category','notes']
        when 'diary_entries' then array['id','entry_date','title','body','gratitude','tomorrow','mood']
        when 'habits' then array['id','title','start_date','active']
        else array['id','habit_id','log_date'] end;
      if jsonb_typeof(payload->'data'->t) is distinct from 'array' then
        raise exception using errcode='22023',message='All six backup arrays are required';
      end if;
      if phase=1 then
        total:=total+jsonb_array_length(payload->'data'->t);
        if total>10000 then raise exception using errcode='22023',message='Backup row limit exceeded';end if;
        if exists(select 1 from jsonb_array_elements(payload->'data'->t) x group by lower(x->>'id') having count(*)>1) then
          raise exception using errcode='22023',message='Duplicate backup record IDs';
        end if;
        if t='diary_entries' and exists(select 1 from jsonb_array_elements(payload->'data'->t) x group by x->>'entry_date' having count(*)>1) then
          raise exception using errcode='22023',message='Duplicate diary dates';
        end if;
        if t='habit_logs' and exists(select 1 from jsonb_array_elements(payload->'data'->t) x group by lower(x->>'habit_id'),x->>'log_date' having count(*)>1) then
          raise exception using errcode='22023',message='Duplicate habit log dates';
        end if;
      else
        added:=0;skipped:=0;
        defaults:=case t
          when 'goals' then '{"category":"자기계발","description":"","start_date":null,"target_date":null,"progress_mode":"manual","progress":0}'::jsonb
          when 'tasks' then '{"due_date":null,"priority":"B","priority_order":1,"status":"open","goal_id":null,"notes":"","push_preview":false}'::jsonb
          when 'events' then '{"event_time":null,"category":"개인","notes":""}'::jsonb
          when 'diary_entries' then '{"title":"","body":"","gratitude":"","tomorrow":"","mood":"calm"}'::jsonb
          when 'habits' then '{"active":true}'::jsonb else '{}'::jsonb end;
        select string_agg(quote_ident(c),',') into column_list from unnest(cols) c;
      end if;
      for r in select value from jsonb_array_elements(payload->'data'->t) loop
        if phase=1 then
          if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'id') is distinct from 'string'
             or r->>'id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            raise exception using errcode='22023',message='Invalid backup record ID';
          end if;
          if exists(select 1 from jsonb_object_keys(r) k where k<>all(cols||array['created_at','updated_at'])) then
            raise exception using errcode='22023',message='Unexpected record fields or owner';
          end if;
          foreach col in array cols||array['created_at','updated_at'] loop
            if not r?col then continue;end if;
            if col in ('progress','priority_order') then
              if jsonb_typeof(r->col) is distinct from 'number' then raise exception using errcode='22023',message='Invalid numeric backup field';end if;
              number_value:=(r->>col)::numeric;
              if number_value<>trunc(number_value) or (col='progress' and (number_value<0 or number_value>100))
                 or (col='priority_order' and (number_value<1 or number_value>999)) then
                raise exception using errcode='22023',message='Numeric backup field out of range';
              end if;
            elsif col in ('active','push_preview') then
              if jsonb_typeof(r->col) is distinct from 'boolean' then raise exception using errcode='22023',message='Invalid active flag';end if;
            elsif col in ('goal_id','due_date','start_date','target_date','event_time') and r->col='null'::jsonb then
              continue;
            elsif jsonb_typeof(r->col) is distinct from 'string' then
              raise exception using errcode='22023',message='Invalid text backup field';
            end if;
            if col='title' and char_length(r->>col)>200
               or col in ('body','description','notes','gratitude','tomorrow','category') and char_length(r->>col)>20000 then
              raise exception using errcode='22023',message='Backup text length exceeded';
            end if;
            if col in ('created_at','updated_at') then perform (r->>col)::timestamptz;
            elsif col in ('due_date','start_date','target_date','event_date','entry_date','log_date') and r->>col<>'' then
              if r->>col !~ '^\d{4}-\d{2}-\d{2}$' then raise exception using errcode='22023',message='Invalid date format';end if;
              perform (r->>col)::date;
            elsif col in ('goal_id','habit_id') and r->>col<>'' then
              perform (r->>col)::uuid;
            end if;
          end loop;
          if t in ('goals','tasks','events','habits') and (jsonb_typeof(r->'title') is distinct from 'string' or char_length(btrim(r->>'title')) not between 1 and 200) then
            raise exception using errcode='22023',message='Invalid required title';
          end if;
          col:=case t when 'events' then 'event_date' when 'diary_entries' then 'entry_date' when 'habits' then 'start_date' when 'habit_logs' then 'log_date' else null end;
          if col is not null and (jsonb_typeof(r->col) is distinct from 'string' or coalesce(r->>col,'')='') then
            raise exception using errcode='22023',message='Required backup date missing';
          end if;
          if r?'priority' and r->>'priority'<>all(array['A','B','C'])
             or r?'status' and r->>'status'<>all(array['open','done'])
             or r?'progress_mode' and r->>'progress_mode'<>all(array['manual','tasks'])
             or r?'mood' and r->>'mood'<>all(array['happy','calm','tired','sad','angry','study','win','travel','love','rest','focus','hope']) then
            raise exception using errcode='22023',message='Invalid backup enum';
          end if;
          if t='goals' and nullif(r->>'start_date','')::date>nullif(r->>'target_date','')::date then
            raise exception using errcode='22023',message='Goal date range invalid';
          end if;
          if t='events' and nullif(r->>'event_time','') is not null then
            if r->>'event_time' !~ '^(([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?|24:00(:00(\.0{1,6})?)?)$' then
              raise exception using errcode='22023',message='Invalid event time';
            end if;
            perform (r->>'event_time')::time;
          end if;
          if t='tasks' and nullif(r->>'goal_id','') is not null and not exists(select 1 from jsonb_array_elements(payload->'data'->'goals') g where (g->>'id')::uuid=(r->>'goal_id')::uuid) then
            raise exception using errcode='22023',message='Missing backup goal';
          end if;
          if t='habit_logs' and (nullif(r->>'habit_id','') is null or not exists(select 1 from jsonb_array_elements(payload->'data'->'habits') h where (h->>'id')::uuid=(r->>'habit_id')::uuid)) then
            raise exception using errcode='22023',message='Missing backup habit';
          end if;
          continue;
        end if;
        source_id:=(r->>'id')::uuid;
        derived_id:=substr(encode(sha256(convert_to('my-life-planner/restore/v1:'||auth.uid()::text||':'||t||':'||source_id::text,'UTF8')),'hex'),1,32)::uuid;
        -- Invoker SELECT is constrained by RLS. A foreign source UUID never
        -- resolves to another user's row; imported data receives a scoped ID.
        execute format('select id from public.%I where id=$1 or id=$2 order by case when id=$1 then 0 else 1 end limit 1',t)
          into target_id using source_id,derived_id;
        doc:=defaults||(r-array['created_at','updated_at'])||jsonb_build_object('id',derived_id);
        foreach col in array array['due_date','start_date','target_date','event_time'] loop
          if doc->>col='' then doc:=jsonb_set(doc,array[col],'null'::jsonb);end if;
        end loop;
        if t='tasks' then
          linked_id:=case when nullif(r->>'goal_id','') is not null then (goal_map->>((r->>'goal_id')::uuid)::text)::uuid else null end;
          doc:=doc||jsonb_build_object('goal_id',linked_id);
        elsif t='habit_logs' then
          linked_id:=(habit_map->>((r->>'habit_id')::uuid)::text)::uuid;
          doc:=doc||jsonb_build_object('habit_id',linked_id);
        end if;
        if target_id is null and t='diary_entries' then
          select id into target_id from public.diary_entries where entry_date=(r->>'entry_date')::date;
        elsif target_id is null and t='habit_logs' then
          select id into target_id from public.habit_logs where habit_id=linked_id and log_date=(r->>'log_date')::date;
        end if;
        if target_id is null then
          execute format('insert into public.%I(%s) select %s from jsonb_populate_record(null::public.%I,$1) on conflict do nothing returning id',t,column_list,column_list,t)
            into inserted_id using doc;
          if inserted_id is not null then target_id:=inserted_id;added:=added+1;
          else
            -- A concurrent restore/edit may have inserted the same ID/date.
            execute format('select id from public.%I where id=$1',t) into target_id using derived_id;
            if target_id is null and t='diary_entries' then
              select id into target_id from public.diary_entries where entry_date=(r->>'entry_date')::date;
            elsif target_id is null and t='habit_logs' then
              select id into target_id from public.habit_logs where habit_id=linked_id and log_date=(r->>'log_date')::date;
            end if;
            if target_id is null then raise exception using errcode='22023',message='Backup record ID conflict';end if;
            skipped:=skipped+1;
          end if;
        else skipped:=skipped+1;
        end if;
        if t='goals' then goal_map:=goal_map||jsonb_build_object(source_id::text,target_id::text);
        elsif t='habits' then habit_map:=habit_map||jsonb_build_object(source_id::text,target_id::text);
        end if;
      end loop;
      if phase=2 then result:=result||jsonb_build_object(t,jsonb_build_object('added',added,'skipped',skipped));end if;
    end loop;
  end loop;
  return jsonb_build_object('counts',result);
end;
$$;
revoke all on function public.mlp_restore_backup(jsonb) from public,anon;
grant execute on function public.mlp_restore_backup(jsonb) to authenticated;

alter function public.mlp_push_claim(uuid,uuid) rename to mlp_push_claim_without_preview;
revoke all on function public.mlp_push_claim_without_preview(uuid,uuid) from public,anon,authenticated;
create function public.mlp_push_claim(job uuid,secret uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; owner_id uuid; day date; preview text;
begin
 result:=public.mlp_push_claim_without_preview(job,secret);
 if result is null or result->>'kind'='setup' or result->>'skip'='true' then return result;end if;
 select d.user_id,j.job_day into owner_id,day from mlp_private.push_jobs j join mlp_private.push_devices d on d.id=j.device_id where j.id=job;
 select string_agg(line,E'\n' order by due_date,id) into preview from (
 select id,due_date,left(title,80)||case when notes<>'' then ' — '||left(notes,80) else '' end as line from public.tasks
 where user_id=owner_id and status='open' and due_date<=day and push_preview is true order by due_date,id limit 3) t;
 return result||jsonb_build_object('preview_body',case when preview is null then null else left(preview,500)||E'\n자세한 내용은 앱에서 확인하세요.' end);
end$$;
revoke all on function public.mlp_push_claim(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mlp_push_claim(uuid,uuid) to service_role;
commit;
