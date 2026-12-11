-- Candidate: apply after Final Cut and existing scheduler; no activation.
begin;
create or replace function public.cga_schedule_make_due(p_id uuid,p_actor uuid,p_expected_at timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.portfolio_crm_scheduled_mail%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 if not exists(select 1 from public.portfolio_crm_schedule_control where enabled) then return jsonb_build_object('status','schedule_disabled');end if;
 select * into job from public.portfolio_crm_scheduled_mail where id=p_id and actor_id=p_actor for update;
 if not found or job.status<>'scheduled' or job.scheduled_at is distinct from p_expected_at then return jsonb_build_object('status','not_pending');end if;
 if exists(select 1 from public.portfolio_crm_mail where id=p_id) then return jsonb_build_object('status','conflict');end if;
 update public.portfolio_crm_scheduled_mail set scheduled_at=least(job.scheduled_at,clock_timestamp()) where id=p_id;
 return jsonb_build_object('status','queued_now');
end$$;
revoke all on function public.cga_schedule_make_due(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.cga_schedule_make_due(uuid,uuid,timestamptz) to service_role;
create or replace function public.cga_schedule_recover_draft(p_id uuid,p_actor uuid,p_expected_at timestamptz,p_payload jsonb,p_draft jsonb,p_revision uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.portfolio_crm_scheduled_mail%rowtype; inserted uuid;
begin
 if current_user<>'service_role' then raise exception 'forbidden';end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 select * into job from public.portfolio_crm_scheduled_mail where id=p_id and actor_id=p_actor for update;
 if not found or job.status<>'scheduled' or job.scheduled_at is distinct from p_expected_at or job.payload is distinct from p_payload then return jsonb_build_object('status','not_pending');end if;
 if exists(select 1 from public.portfolio_crm_mail where id=p_id) then return jsonb_build_object('status','conflict');end if;
 if p_revision is null or p_draft->'attempt' is distinct from 'null'::jsonb or p_draft->>'sender' is distinct from job.payload->>'sender' or p_draft->>'subject' is distinct from job.payload->>'subject' then return jsonb_build_object('status','invalid_draft');end if;
 insert into public.portfolio_crm_drafts(user_id,revision,payload,updated_at)
 values(p_actor,p_revision,p_draft,clock_timestamp()) on conflict(user_id) do nothing returning revision into inserted;
 if inserted is null then return jsonb_build_object('status','draft_exists');end if;
 update public.portfolio_crm_scheduled_mail set status='cancelled',finished_at=clock_timestamp(),detail='recovered_draft' where id=p_id;
 return jsonb_build_object('status','recovered');
end$$;
revoke all on function public.cga_schedule_recover_draft(uuid,uuid,timestamptz,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cga_schedule_recover_draft(uuid,uuid,timestamptz,jsonb,jsonb,uuid) to service_role;
commit;
