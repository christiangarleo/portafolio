-- Four fixed QA identifiers in catalog CHECK constraints replaced with synthetic UUIDs.
-- R07 preliminary metadata-derived fixture. Source: live pg_catalog, 2026-12-06 PET.
-- No production rows, credentials, storage bytes or provider calls.
-- Auth and cron are isolated stubs; storage, other RPCs, triggers and extensions
-- are not a complete Supabase replica. NOT the definitive R07 gate.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated,service_role;
create schema cron;
create table cron.job(jobid bigint generated always as identity primary key,jobname text unique,schedule text,command text,active boolean default true,username text default current_user);
create schema net;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) returns bigint language plpgsql as $$begin raise exception 'external dispatch prohibited in R07 fixture';end$$;
create table public."portfolio_cv_admins"(
 "user_id" uuid not null,
 "created_at" timestamp with time zone default now() not null,
 "approved_email" text not null
);
create table public."portfolio_cv_leads"(
 "id" uuid default gen_random_uuid() not null,
 "kind" text not null,
 "company_name" text not null,
 "ruc" character varying(64),
 "contact_name" text not null,
 "email" text not null,
 "phone" text,
 "position_or_project" text,
 "details" text,
 "status" text default 'nuevo'::text not null,
 "created_at" timestamp with time zone default now() not null,
 "intake_data" jsonb default '{}'::jsonb not null,
 "contact_preference" text,
 "contact_method" text,
 "contact_time" text,
 "observations" text,
 "intake_version" smallint default 1 not null,
 "decision_status" text default 'pendiente'::text not null,
 "decision_at" timestamp with time zone,
 "decision_reason" text,
 "cv_document_id" uuid,
 "meeting_at" timestamp with time zone,
 "meeting_mode" text,
 "meeting_link" text,
 "meeting_notes" text,
 "email_sent_at" timestamp with time zone,
 "whatsapp_sent_at" timestamp with time zone,
 "contact_override_at" timestamp with time zone,
 "language" text default 'es'::text not null
);
create table public."portfolio_cv_documents"(
 "id" uuid default gen_random_uuid() not null,
 "company_name" text not null,
 "ruc" character varying(64) not null,
 "role_name" text default 'CV personalizado'::text not null,
 "storage_path" text,
 "original_filename" text not null,
 "is_main" boolean default true not null,
 "is_active" boolean default true not null,
 "expires_at" timestamp with time zone,
 "created_at" timestamp with time zone default now() not null,
 "updated_at" timestamp with time zone default now() not null,
 "application_status" text default 'preparado'::text not null,
 "library_file_id" uuid,
 "lead_id" uuid not null,
 "retired_at" timestamp with time zone,
 "portal_token_hash" text,
 "portal_expires_at" timestamp with time zone
);
create table public."portfolio_crm_mail"(
 "id" uuid not null,
 "lead_id" uuid,
 "actor_id" uuid not null,
 "recipient" text not null,
 "sender" text not null,
 "subject" text not null,
 "body" text not null,
 "context" text not null,
 "status" text default 'pending'::text not null,
 "provider_id" text,
 "created_at" timestamp with time zone default now() not null,
 "accepted_at" timestamp with time zone,
 "reply_address" text,
 "in_reply_to" uuid
);
create table public."portfolio_crm_inbound"(
 "id" uuid default gen_random_uuid() not null,
 "provider_email_id" uuid not null,
 "outbound_id" uuid,
 "lead_id" uuid,
 "sender" text not null,
 "subject" text not null,
 "body" text not null,
 "body_limited" boolean default false not null,
 "received_at" timestamp with time zone default now() not null,
 "read_at" timestamp with time zone,
 "recipients" text[] default '{}'::text[] not null,
 "attachment_count" integer default 0 not null
);
create table public."portfolio_crm_files"(
 "id" uuid not null,
 "user_id" uuid not null,
 "name" text not null,
 "mime" text not null,
 "size" integer not null,
 "sha" text not null,
 "reusable" boolean default false not null,
 "scan_status" text default 'pending'::text not null,
 "scanned_at" timestamp with time zone,
 "scanner_version" text,
 "scan_sha" text,
 "created_at" timestamp with time zone default now() not null,
 "library_kind" text,
 "library_title" text,
 "library_archived" boolean default false not null,
 "library_retention_days" smallint,
 "library_expires_at" timestamp with time zone
);
create table public."portfolio_crm_inbound_attachments"(
 "inbound_id" uuid not null,
 "provider_attachment_id" text not null,
 "file_id" uuid not null,
 "created_at" timestamp with time zone default now() not null
);
create table public."portfolio_crm_drafts"(
 "user_id" uuid not null,
 "revision" uuid not null,
 "payload" jsonb not null,
 "updated_at" timestamp with time zone default now() not null
);
create table public."portfolio_crm_schedule_control"(
 "id" boolean default true not null,
 "enabled" boolean default false not null
);
create table public."portfolio_crm_scheduled_mail"(
 "id" uuid not null,
 "actor_id" uuid not null,
 "payload" jsonb not null,
 "scheduled_at" timestamp with time zone not null,
 "created_at" timestamp with time zone default clock_timestamp() not null,
 "status" text default 'scheduled'::text not null,
 "claimed_at" timestamp with time zone,
 "finished_at" timestamp with time zone,
 "detail" text
);
create table public."portfolio_crm_remote_scan_jobs"(
 "file_id" uuid not null,
 "source_file_id" uuid,
 "kind" text default 'mail'::text not null,
 "attempts" integer not null,
 "state" text not null,
 "lease_id" uuid,
 "due_at" timestamp with time zone not null,
 "result_sha" text,
 "scanner_version" text,
 "updated_at" timestamp with time zone default now() not null
);
create table public."cga_mail_handoff_053_qa"(
 "inbound_id" uuid not null,
 "provider_email_id" uuid not null,
 "day" date not null,
 "slot" smallint not null,
 "status" text default 'claimed'::text not null,
 "created_at" timestamp with time zone default now() not null
);
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_inbound_id_check" CHECK ((inbound_id = '2f000000-0000-4000-8000-000000000001'::uuid));
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_pkey" PRIMARY KEY (inbound_id);
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_provider_email_id_check" CHECK ((provider_email_id = 'af000000-0000-4000-8000-000000000001'::uuid));
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_provider_email_id_key" UNIQUE (provider_email_id);
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_slot_check" CHECK ((slot = 1));
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_status_check" CHECK ((status = ANY (ARRAY['claimed'::text, 'accepted'::text, 'send_uncertain'::text])));
alter table public."portfolio_crm_drafts" add constraint "portfolio_crm_drafts_payload_check" CHECK (((jsonb_typeof(payload) = 'object'::text) AND (octet_length((payload)::text) <= 24000) AND (payload ?& ARRAY['v'::text, 'sender'::text, 'to'::text, 'subject'::text, 'source'::text, 'rich'::text, 'signature'::text, 'reply'::text, 'attempt'::text]) AND ((payload -> 'v'::text) = '1'::jsonb) AND (jsonb_typeof((payload -> 'sender'::text)) = 'string'::text) AND ((payload ->> 'sender'::text) = ANY (ARRAY[''::text, 'hola@christianarleo.com'::text, 'correo@christianarleo.com'::text])) AND (jsonb_typeof((payload -> 'to'::text)) = 'string'::text) AND (char_length((payload ->> 'to'::text)) <= 254) AND (jsonb_typeof((payload -> 'subject'::text)) = 'string'::text) AND (char_length((payload ->> 'subject'::text)) <= 180) AND (jsonb_typeof((payload -> 'source'::text)) = 'string'::text) AND (char_length((payload ->> 'source'::text)) <= 5000) AND (jsonb_typeof((payload -> 'rich'::text)) = 'boolean'::text) AND (jsonb_typeof((payload -> 'signature'::text)) = 'string'::text) AND (char_length((payload ->> 'signature'::text)) <= 64) AND (((payload -> 'reply'::text) = 'null'::jsonb) OR ((jsonb_typeof((payload -> 'reply'::text)) = 'string'::text) AND ((payload ->> 'reply'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text))) AND (((payload -> 'attempt'::text) = 'null'::jsonb) OR ((jsonb_typeof((payload -> 'attempt'::text)) = 'string'::text) AND ((payload ->> 'attempt'::text) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text)))));
alter table public."portfolio_crm_drafts" add constraint "portfolio_crm_drafts_pkey" PRIMARY KEY (user_id);
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_check" CHECK (((NOT reusable) OR (mime = ANY (ARRAY['image/png'::text, 'image/jpeg'::text, 'image/webp'::text, 'image/gif'::text]))));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_library_shape" CHECK ((((library_kind IS NULL) AND (library_title IS NULL) AND (NOT library_archived) AND (library_retention_days IS NULL) AND (library_expires_at IS NULL)) OR ((library_kind IS NOT NULL) AND (library_kind = ANY (ARRAY['general'::text, 'personalizado'::text, 'otro'::text])) AND ((library_kind = 'otro'::text) OR (mime = 'application/pdf'::text)) AND (NOT reusable) AND (library_title IS NOT NULL) AND ((char_length(btrim(library_title)) >= 1) AND (char_length(btrim(library_title)) <= 140)) AND (library_title = btrim(library_title)) AND (((library_retention_days IS NULL) AND (library_expires_at IS NULL)) OR ((library_retention_days = ANY (ARRAY[1, 3, 7, 15, 30])) AND (library_retention_days IS NOT NULL) AND (library_expires_at IS NOT NULL))))));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_mime_check" CHECK ((mime = ANY (ARRAY['application/pdf'::text, 'image/png'::text, 'image/jpeg'::text, 'image/webp'::text, 'image/gif'::text, 'text/plain'::text, 'application/zip'::text, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'::text, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'::text, 'application/vnd.openxmlformats-officedocument.presentationml.presentation'::text])));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_name_check" CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_pkey" PRIMARY KEY (id);
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_scan_result" CHECK ((((scan_status = 'pending'::text) AND (scanned_at IS NULL) AND (scanner_version IS NULL) AND (scan_sha IS NULL)) OR ((scan_status <> 'pending'::text) AND (scanned_at IS NOT NULL) AND (scanner_version IS NOT NULL) AND ((scan_status <> 'clean'::text) OR ((scan_sha IS NOT NULL) AND (scan_sha = sha))))));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_scan_status_check" CHECK ((scan_status = ANY (ARRAY['pending'::text, 'clean'::text, 'infected'::text, 'error'::text])));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_scanner_version_check" CHECK ((char_length(scanner_version) <= 180));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_sha_check" CHECK ((sha ~ '^[a-f0-9]{64}$'::text));
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_size_check" CHECK (((size >= 1) AND (size <= 5242880)));
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_attachment_count_check" CHECK ((attachment_count >= 0));
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_body_check" CHECK ((char_length(body) <= 20000));
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_pkey" PRIMARY KEY (id);
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_provider_email_id_key" UNIQUE (provider_email_id);
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_recipients_check" CHECK ((cardinality(recipients) <= 100));
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_sender_check" CHECK ((char_length(sender) <= 320));
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_subject_check" CHECK ((char_length(subject) <= 500));
alter table public."portfolio_crm_inbound_attachments" add constraint "portfolio_crm_inbound_attachments_file_id_key" UNIQUE (file_id);
alter table public."portfolio_crm_inbound_attachments" add constraint "portfolio_crm_inbound_attachments_pkey" PRIMARY KEY (inbound_id, provider_attachment_id);
alter table public."portfolio_crm_inbound_attachments" add constraint "portfolio_crm_inbound_attachments_provider_attachment_id_check" CHECK (((char_length(provider_attachment_id) >= 1) AND (char_length(provider_attachment_id) <= 200)));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_body_check" CHECK (((char_length(body) >= 1) AND (char_length(body) <= 5000)));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_context_check" CHECK ((context = ANY (ARRAY['rejection'::text, 'followup'::text, 'general'::text])));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_pkey" PRIMARY KEY (id);
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_reply_address_check" CHECK (((reply_address IS NULL) OR (reply_address ~ '^reply-[a-f0-9-]{36}@respuestas\.christianarleo\.com$'::text)));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_reply_address_key" UNIQUE (reply_address);
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_sender_check" CHECK ((sender = ANY (ARRAY['hola@christianarleo.com'::text, 'correo@christianarleo.com'::text])));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'failed'::text, 'uncertain'::text])));
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_subject_check" CHECK (((char_length(subject) >= 1) AND (char_length(subject) <= 180)));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_attempts_check" CHECK (((attempts >= 1) AND (attempts <= 3)));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_check1" CHECK (((state = 'leased'::text) = (lease_id IS NOT NULL)));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_check2" CHECK (((state = ANY (ARRAY['match'::text, 'no_match'::text])) = ((result_sha IS NOT NULL) AND (scanner_version IS NOT NULL))));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_kind_check" CHECK ((kind = ANY (ARRAY['mail'::text, 'qa'::text])));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_pkey" PRIMARY KEY (file_id);
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_result_sha_check" CHECK (((result_sha IS NULL) OR (result_sha ~ '^[0-9a-f]{64}$'::text)));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_scanner_version_check" CHECK (((scanner_version IS NULL) OR (scanner_version = '0.1.0-pilot'::text)));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_source_check" CHECK ((((kind = 'mail'::text) AND (source_file_id IS NOT NULL) AND (source_file_id = file_id) AND (file_id <> ALL (ARRAY['1f000000-0000-4000-8000-000000000001'::uuid, '1f000000-0000-4000-8000-000000000002'::uuid]))) OR ((kind = 'qa'::text) AND (source_file_id IS NULL) AND (file_id = ANY (ARRAY['1f000000-0000-4000-8000-000000000001'::uuid, '1f000000-0000-4000-8000-000000000002'::uuid])))));
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_state_check" CHECK ((state = ANY (ARRAY['leased'::text, 'retry'::text, 'match'::text, 'no_match'::text, 'incomplete'::text, 'exhausted'::text])));
alter table public."portfolio_crm_schedule_control" add constraint "portfolio_crm_schedule_control_id_check" CHECK (id);
alter table public."portfolio_crm_schedule_control" add constraint "portfolio_crm_schedule_control_pkey" PRIMARY KEY (id);
alter table public."portfolio_crm_scheduled_mail" add constraint "portfolio_crm_scheduled_mail_check" CHECK (((jsonb_typeof(payload) = 'object'::text) AND (octet_length((payload)::text) <= 24000) AND ((payload ->> 'id'::text) = (id)::text) AND ((payload ->> 'context'::text) = 'general'::text)));
alter table public."portfolio_crm_scheduled_mail" add constraint "portfolio_crm_scheduled_mail_pkey" PRIMARY KEY (id);
alter table public."portfolio_crm_scheduled_mail" add constraint "portfolio_crm_scheduled_mail_status_check" CHECK ((status = ANY (ARRAY['scheduled'::text, 'dispatching'::text, 'accepted'::text, 'failed'::text, 'uncertain'::text, 'cancelled'::text])));
alter table public."portfolio_cv_admins" add constraint "portfolio_cv_admins_pkey" PRIMARY KEY (user_id);
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_application_status_check" CHECK ((application_status = ANY (ARRAY['preparado'::text, 'postulado'::text, 'en_proceso'::text, 'finalizado'::text])));
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_company_name_check" CHECK (((char_length(company_name) >= 2) AND (char_length(company_name) <= 140)));
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_one_source" CHECK (((storage_path IS NOT NULL) <> (library_file_id IS NOT NULL)));
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_pkey" PRIMARY KEY (id);
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_ruc_check" CHECK ((((ruc)::text = btrim((ruc)::text)) AND ((char_length((ruc)::text) >= 1) AND (char_length((ruc)::text) <= 64))));
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_storage_path_key" UNIQUE (storage_path);
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_portal_grant_shape" CHECK ((((portal_token_hash IS NULL) AND (portal_expires_at IS NULL)) OR ((portal_token_hash IS NOT NULL) AND (portal_token_hash ~ '^[0-9a-f]{64}$'::text) AND (portal_expires_at IS NOT NULL))));
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_scoped_private" CHECK (((library_file_id IS NOT NULL) AND (storage_path IS NULL) AND (NOT is_active) AND (NOT is_main)));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_company_name_check" CHECK (((char_length(company_name) >= 2) AND (char_length(company_name) <= 160)));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_contact_name_check" CHECK (((char_length(contact_name) >= 2) AND (char_length(contact_name) <= 140)));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_decision_check" CHECK ((decision_status = ANY (ARRAY['pendiente'::text, 'avanzar'::text, 'rechazada'::text])));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_email_check" CHECK (((char_length(email) >= 5) AND (char_length(email) <= 200)));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_intake_object_check" CHECK ((jsonb_typeof(intake_data) = 'object'::text));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_kind_check" CHECK ((kind = ANY (ARRAY['solicitud_cv'::text, 'in_house'::text, 'proyecto'::text])));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_language_check" CHECK ((language = ANY (ARRAY['es'::text, 'en'::text])));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_meeting_mode_check" CHECK (((meeting_mode IS NULL) OR (meeting_mode = ANY (ARRAY['virtual'::text, 'presencial'::text, 'a_definir'::text]))));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_method_check" CHECK (((contact_method IS NULL) OR (contact_method = ANY (ARRAY['whatsapp'::text, 'llamada'::text, 'email'::text]))));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_observations_check" CHECK (((observations IS NULL) OR (char_length(observations) <= 1000)));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_pkey" PRIMARY KEY (id);
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_preference_check" CHECK (((contact_preference IS NULL) OR (contact_preference = ANY (ARRAY['contactame'::text, 'empresa_contacta'::text]))));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_ruc_check" CHECK (((ruc IS NULL) OR (((ruc)::text = btrim((ruc)::text)) AND ((char_length((ruc)::text) >= 1) AND (char_length((ruc)::text) <= 64)))));
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_status_check" CHECK ((status = ANY (ARRAY['nuevo'::text, 'contactado'::text, 'en_evaluacion'::text, 'cerrado'::text])));
alter table public."cga_mail_handoff_053_qa" add constraint "cga_mail_handoff_053_qa_inbound_id_fkey" FOREIGN KEY (inbound_id) REFERENCES portfolio_crm_inbound(id) ON DELETE RESTRICT;
alter table public."portfolio_crm_drafts" add constraint "portfolio_crm_drafts_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."portfolio_crm_files" add constraint "portfolio_crm_files_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_lead_id_fkey" FOREIGN KEY (lead_id) REFERENCES portfolio_cv_leads(id) ON DELETE SET NULL;
alter table public."portfolio_crm_inbound" add constraint "portfolio_crm_inbound_outbound_id_fkey" FOREIGN KEY (outbound_id) REFERENCES portfolio_crm_mail(id) ON DELETE SET NULL;
alter table public."portfolio_crm_inbound_attachments" add constraint "portfolio_crm_inbound_attachments_file_id_fkey" FOREIGN KEY (file_id) REFERENCES portfolio_crm_files(id) ON DELETE CASCADE;
alter table public."portfolio_crm_inbound_attachments" add constraint "portfolio_crm_inbound_attachments_inbound_id_fkey" FOREIGN KEY (inbound_id) REFERENCES portfolio_crm_inbound(id) ON DELETE CASCADE;
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_in_reply_to_fkey" FOREIGN KEY (in_reply_to) REFERENCES portfolio_crm_inbound(id) ON DELETE SET NULL;
alter table public."portfolio_crm_mail" add constraint "portfolio_crm_mail_lead_id_fkey" FOREIGN KEY (lead_id) REFERENCES portfolio_cv_leads(id) ON DELETE SET NULL;
alter table public."portfolio_crm_remote_scan_jobs" add constraint "portfolio_crm_remote_scan_jobs_source_file_id_fkey" FOREIGN KEY (source_file_id) REFERENCES portfolio_crm_files(id) ON DELETE CASCADE;
alter table public."portfolio_cv_admins" add constraint "portfolio_cv_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_lead_id_fkey" FOREIGN KEY (lead_id) REFERENCES portfolio_cv_leads(id) ON DELETE RESTRICT;
alter table public."portfolio_cv_documents" add constraint "portfolio_cv_documents_library_file_id_fkey" FOREIGN KEY (library_file_id) REFERENCES portfolio_crm_files(id) ON DELETE RESTRICT;
alter table public."portfolio_cv_leads" add constraint "portfolio_cv_leads_cv_document_id_fkey" FOREIGN KEY (cv_document_id) REFERENCES portfolio_cv_documents(id) ON DELETE SET NULL;
CREATE INDEX portfolio_crm_files_expiry ON public.portfolio_crm_files USING btree (library_expires_at) WHERE (library_expires_at IS NOT NULL);
CREATE UNIQUE INDEX portfolio_crm_files_library_owner_sha ON public.portfolio_crm_files USING btree (user_id, sha) WHERE (library_kind IS NOT NULL);
CREATE INDEX portfolio_crm_files_owner_created ON public.portfolio_crm_files USING btree (user_id, created_at DESC);
CREATE INDEX portfolio_crm_files_scan_queue ON public.portfolio_crm_files USING btree (created_at) WHERE (scan_status = 'pending'::text);
CREATE INDEX portfolio_crm_inbound_lead_time ON public.portfolio_crm_inbound USING btree (lead_id, received_at DESC);
CREATE INDEX portfolio_crm_inbound_received ON public.portfolio_crm_inbound USING btree (received_at DESC, id DESC);
CREATE INDEX portfolio_crm_inbound_unread ON public.portfolio_crm_inbound USING btree (lead_id) WHERE (read_at IS NULL);
CREATE INDEX portfolio_crm_mail_lead_time ON public.portfolio_crm_mail USING btree (lead_id, created_at DESC);
CREATE INDEX portfolio_crm_mail_time ON public.portfolio_crm_mail USING btree (created_at);
CREATE INDEX cga_mail_schedule_actor ON public.portfolio_crm_scheduled_mail USING btree (actor_id, scheduled_at);
CREATE INDEX cga_mail_schedule_due ON public.portfolio_crm_scheduled_mail USING btree (scheduled_at, id) WHERE (status = 'scheduled'::text);
CREATE UNIQUE INDEX portfolio_cv_admins_single_owner_idx ON public.portfolio_cv_admins USING btree ((true));
CREATE INDEX portfolio_cv_documents_library_file ON public.portfolio_cv_documents USING btree (library_file_id) WHERE (library_file_id IS NOT NULL);
CREATE INDEX portfolio_cv_documents_lookup_idx ON public.portfolio_cv_documents USING btree (ruc, is_active, is_main, created_at DESC);
CREATE UNIQUE INDEX portfolio_cv_one_current_per_lead ON public.portfolio_cv_documents USING btree (lead_id) WHERE (retired_at IS NULL);
CREATE UNIQUE INDEX portfolio_cv_portal_token_unique ON public.portfolio_cv_documents USING btree (portal_token_hash) WHERE (portal_token_hash IS NOT NULL);
CREATE INDEX portfolio_cv_leads_recent_idx ON public.portfolio_cv_leads USING btree (created_at DESC);
revoke all on public."cga_mail_handoff_053_qa" from public,anon,authenticated,service_role;
alter table public."cga_mail_handoff_053_qa" enable row level security;
revoke all on public."portfolio_crm_drafts" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_drafts" enable row level security;
revoke all on public."portfolio_crm_files" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_files" enable row level security;
revoke all on public."portfolio_crm_inbound" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_inbound" enable row level security;
revoke all on public."portfolio_crm_inbound_attachments" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_inbound_attachments" enable row level security;
revoke all on public."portfolio_crm_mail" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_mail" enable row level security;
revoke all on public."portfolio_crm_remote_scan_jobs" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_remote_scan_jobs" enable row level security;
revoke all on public."portfolio_crm_schedule_control" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_schedule_control" enable row level security;
revoke all on public."portfolio_crm_scheduled_mail" from public,anon,authenticated,service_role;
alter table public."portfolio_crm_scheduled_mail" enable row level security;
revoke all on public."portfolio_cv_admins" from public,anon,authenticated,service_role;
alter table public."portfolio_cv_admins" enable row level security;
revoke all on public."portfolio_cv_documents" from public,anon,authenticated,service_role;
alter table public."portfolio_cv_documents" enable row level security;
revoke all on public."portfolio_cv_leads" from public,anon,authenticated,service_role;
alter table public."portfolio_cv_leads" enable row level security;
grant INSERT on public."cga_mail_handoff_053_qa" to "service_role";
grant SELECT on public."cga_mail_handoff_053_qa" to "service_role";
grant UPDATE on public."cga_mail_handoff_053_qa" to "service_role";
grant DELETE on public."portfolio_crm_drafts" to "authenticated";
grant INSERT on public."portfolio_crm_drafts" to "authenticated";
grant SELECT on public."portfolio_crm_drafts" to "authenticated";
grant UPDATE on public."portfolio_crm_drafts" to "authenticated";
grant DELETE on public."portfolio_crm_drafts" to "service_role";
grant INSERT on public."portfolio_crm_drafts" to "service_role";
grant REFERENCES on public."portfolio_crm_drafts" to "service_role";
grant SELECT on public."portfolio_crm_drafts" to "service_role";
grant TRIGGER on public."portfolio_crm_drafts" to "service_role";
grant TRUNCATE on public."portfolio_crm_drafts" to "service_role";
grant UPDATE on public."portfolio_crm_drafts" to "service_role";
grant SELECT on public."portfolio_crm_files" to "authenticated";
grant DELETE on public."portfolio_crm_files" to "service_role";
grant INSERT on public."portfolio_crm_files" to "service_role";
grant REFERENCES on public."portfolio_crm_files" to "service_role";
grant SELECT on public."portfolio_crm_files" to "service_role";
grant TRIGGER on public."portfolio_crm_files" to "service_role";
grant TRUNCATE on public."portfolio_crm_files" to "service_role";
grant UPDATE on public."portfolio_crm_files" to "service_role";
grant SELECT on public."portfolio_crm_inbound" to "authenticated";
grant DELETE on public."portfolio_crm_inbound" to "service_role";
grant INSERT on public."portfolio_crm_inbound" to "service_role";
grant REFERENCES on public."portfolio_crm_inbound" to "service_role";
grant SELECT on public."portfolio_crm_inbound" to "service_role";
grant TRIGGER on public."portfolio_crm_inbound" to "service_role";
grant TRUNCATE on public."portfolio_crm_inbound" to "service_role";
grant UPDATE on public."portfolio_crm_inbound" to "service_role";
grant SELECT on public."portfolio_crm_inbound_attachments" to "authenticated";
grant INSERT on public."portfolio_crm_inbound_attachments" to "service_role";
grant SELECT on public."portfolio_crm_inbound_attachments" to "service_role";
grant SELECT on public."portfolio_crm_mail" to "authenticated";
grant DELETE on public."portfolio_crm_mail" to "service_role";
grant INSERT on public."portfolio_crm_mail" to "service_role";
grant REFERENCES on public."portfolio_crm_mail" to "service_role";
grant SELECT on public."portfolio_crm_mail" to "service_role";
grant TRIGGER on public."portfolio_crm_mail" to "service_role";
grant TRUNCATE on public."portfolio_crm_mail" to "service_role";
grant UPDATE on public."portfolio_crm_mail" to "service_role";
grant INSERT on public."portfolio_crm_remote_scan_jobs" to "service_role";
grant SELECT on public."portfolio_crm_remote_scan_jobs" to "service_role";
grant UPDATE on public."portfolio_crm_remote_scan_jobs" to "service_role";
grant DELETE on public."portfolio_crm_schedule_control" to "service_role";
grant INSERT on public."portfolio_crm_schedule_control" to "service_role";
grant REFERENCES on public."portfolio_crm_schedule_control" to "service_role";
grant SELECT on public."portfolio_crm_schedule_control" to "service_role";
grant TRIGGER on public."portfolio_crm_schedule_control" to "service_role";
grant TRUNCATE on public."portfolio_crm_schedule_control" to "service_role";
grant UPDATE on public."portfolio_crm_schedule_control" to "service_role";
grant DELETE on public."portfolio_crm_scheduled_mail" to "service_role";
grant INSERT on public."portfolio_crm_scheduled_mail" to "service_role";
grant REFERENCES on public."portfolio_crm_scheduled_mail" to "service_role";
grant SELECT on public."portfolio_crm_scheduled_mail" to "service_role";
grant TRIGGER on public."portfolio_crm_scheduled_mail" to "service_role";
grant TRUNCATE on public."portfolio_crm_scheduled_mail" to "service_role";
grant UPDATE on public."portfolio_crm_scheduled_mail" to "service_role";
grant SELECT on public."portfolio_cv_admins" to "authenticated";
grant DELETE on public."portfolio_cv_admins" to "service_role";
grant INSERT on public."portfolio_cv_admins" to "service_role";
grant REFERENCES on public."portfolio_cv_admins" to "service_role";
grant SELECT on public."portfolio_cv_admins" to "service_role";
grant TRIGGER on public."portfolio_cv_admins" to "service_role";
grant TRUNCATE on public."portfolio_cv_admins" to "service_role";
grant UPDATE on public."portfolio_cv_admins" to "service_role";
grant REFERENCES on public."portfolio_cv_documents" to "authenticated";
grant SELECT on public."portfolio_cv_documents" to "authenticated";
grant TRIGGER on public."portfolio_cv_documents" to "authenticated";
grant DELETE on public."portfolio_cv_documents" to "service_role";
grant INSERT on public."portfolio_cv_documents" to "service_role";
grant REFERENCES on public."portfolio_cv_documents" to "service_role";
grant SELECT on public."portfolio_cv_documents" to "service_role";
grant TRIGGER on public."portfolio_cv_documents" to "service_role";
grant TRUNCATE on public."portfolio_cv_documents" to "service_role";
grant UPDATE on public."portfolio_cv_documents" to "service_role";
grant DELETE on public."portfolio_cv_leads" to "authenticated";
grant INSERT on public."portfolio_cv_leads" to "authenticated";
grant REFERENCES on public."portfolio_cv_leads" to "authenticated";
grant SELECT on public."portfolio_cv_leads" to "authenticated";
grant TRIGGER on public."portfolio_cv_leads" to "authenticated";
grant TRUNCATE on public."portfolio_cv_leads" to "authenticated";
grant UPDATE on public."portfolio_cv_leads" to "authenticated";
grant DELETE on public."portfolio_cv_leads" to "service_role";
grant INSERT on public."portfolio_cv_leads" to "service_role";
grant REFERENCES on public."portfolio_cv_leads" to "service_role";
grant SELECT on public."portfolio_cv_leads" to "service_role";
grant TRIGGER on public."portfolio_cv_leads" to "service_role";
grant TRUNCATE on public."portfolio_cv_leads" to "service_role";
grant UPDATE on public."portfolio_cv_leads" to "service_role";
grant INSERT ("id") on public."portfolio_crm_files" to "authenticated";
grant UPDATE ("library_archived") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("library_kind") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("library_retention_days") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("library_title") on public."portfolio_crm_files" to "authenticated";
grant UPDATE ("library_title") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("mime") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("name") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("reusable") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("sha") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("size") on public."portfolio_crm_files" to "authenticated";
grant INSERT ("user_id") on public."portfolio_crm_files" to "authenticated";
grant UPDATE ("read_at") on public."portfolio_crm_inbound" to "authenticated";
create policy "Owner approved admin draft" on public."portfolio_crm_drafts" as permissive for all to "authenticated" using (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))))))) with check (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))))))));
create policy "Owner approved admin edits CV catalog labels" on public."portfolio_crm_files" as permissive for update to "authenticated" using (((library_kind IS NOT NULL) AND (user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))))))) with check (((library_kind IS NOT NULL) AND (user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))))))));
create policy "Owner approved admin inserts file metadata" on public."portfolio_crm_files" as permissive for insert to "authenticated" with check (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))))))));
create policy "Owner approved admin reads file metadata" on public."portfolio_crm_files" as permissive for select to "authenticated" using (((user_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))))))));
create policy "Approved admins mark inbound read" on public."portfolio_crm_inbound" as permissive for update to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text)))))))) with check ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))))));
create policy "Approved admins read inbound mail" on public."portfolio_crm_inbound" as permissive for select to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))))));
create policy "Read inbound attachment only with message and file access" on public."portfolio_crm_inbound_attachments" as permissive for select to "authenticated" using (((EXISTS ( SELECT 1
   FROM portfolio_crm_inbound m
  WHERE (m.id = portfolio_crm_inbound_attachments.inbound_id))) AND (EXISTS ( SELECT 1
   FROM portfolio_crm_files f
  WHERE (f.id = portfolio_crm_inbound_attachments.file_id)))));
create policy "Approved admins read CRM mail" on public."portfolio_crm_mail" as permissive for select to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE ((a.user_id = ( SELECT auth.uid() AS uid)) AND (lower(a.approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))))));
create policy "Admin puede verificar su membresia" on public."portfolio_cv_admins" as permissive for select to "authenticated" using (((user_id = ( SELECT auth.uid() AS uid)) AND (lower(approved_email) = lower(( SELECT (auth.jwt() ->> 'email'::text))))));
create policy "Admin puede borrar CV" on public."portfolio_cv_documents" as permissive for delete to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "Admin puede editar CV" on public."portfolio_cv_documents" as permissive for update to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) with check ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "Admin puede leer CV" on public."portfolio_cv_documents" as permissive for select to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "Admin puede subir CV" on public."portfolio_cv_documents" as permissive for insert to "authenticated" with check ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "CV reference owner ceiling" on public."portfolio_cv_documents" as restrictive for all to "authenticated" using (((library_file_id IS NULL) OR (EXISTS ( SELECT 1
   FROM portfolio_crm_files f
  WHERE ((f.id = portfolio_cv_documents.library_file_id) AND (f.user_id = ( SELECT auth.uid() AS uid)) AND (f.library_kind IS NOT NULL)))))) with check (((library_file_id IS NULL) OR (EXISTS ( SELECT 1
   FROM portfolio_crm_files f
  WHERE ((f.id = portfolio_cv_documents.library_file_id) AND (f.user_id = ( SELECT auth.uid() AS uid)) AND (f.library_kind IS NOT NULL))))));
create policy "Admin puede marcar solicitudes" on public."portfolio_cv_leads" as permissive for update to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) with check ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
create policy "Admin puede ver solicitudes" on public."portfolio_cv_leads" as permissive for select to "authenticated" using ((EXISTS ( SELECT 1
   FROM portfolio_cv_admins a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE OR REPLACE FUNCTION public.reserve_portfolio_crm_general_mail(p_id uuid, p_actor uuid, p_recipient text, p_subject text, p_body text, p_reply uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare target_id uuid; declare prior public.portfolio_crm_mail%rowtype; declare address text; declare n int;
begin
 if current_user<>'service_role' then raise exception 'forbidden'; end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden'); end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 address=lower(btrim(p_recipient));
 if address is null or char_length(address)>254 or address !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then return jsonb_build_object('status','invalid_email');end if;
 if p_reply is not null and not exists(select 1 from public.portfolio_crm_inbound where id=p_reply and lower(btrim(sender))=address) then return jsonb_build_object('status','invalid_reply');end if;
 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
  if prior.actor_id<>p_actor or prior.context<>'general' or lower(prior.recipient)<>address or prior.subject<>p_subject or prior.body<>p_body or prior.in_reply_to is distinct from p_reply then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 if exists(select 1 from public.portfolio_cv_leads where lower(btrim(email))=address and contact_preference='empresa_contacta' and contact_override_at is null) then return jsonb_build_object('status','contact_blocked');end if;
 if exists(select 1 from public.portfolio_cv_leads where lower(btrim(email))=address and coalesce(decision_status,'pendiente') not in ('avanzar','rechazada')) then return jsonb_build_object('status','decision_changed');end if;
 select count(*) into n from public.portfolio_cv_leads where lower(btrim(email))=address;
 if n=1 then select id into target_id from public.portfolio_cv_leads where lower(btrim(email))=address;end if;
 if (select count(*) from public.portfolio_crm_mail where created_at>clock_timestamp()-interval '24 hours')>=90 then return jsonb_build_object('status','limit');end if;
 if exists(select 1 from public.portfolio_crm_mail where lower(recipient)=address and status in ('pending','uncertain') and created_at>clock_timestamp()-interval '24 hours') then return jsonb_build_object('status','uncertain_previous');end if;
 if exists(select 1 from public.portfolio_crm_mail where lower(recipient)=address and subject=p_subject and body=p_body and status='accepted' and created_at>clock_timestamp()-interval '10 minutes') then return jsonb_build_object('status','duplicate');end if;
 insert into public.portfolio_crm_mail(id,lead_id,actor_id,recipient,sender,subject,body,context,in_reply_to) values(p_id,target_id,p_actor,address,'hola@christianarleo.com',p_subject,p_body,'general',p_reply);
 return jsonb_build_object('status','reserved','recipient',address);
end $function$;
revoke all on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid) to service_role;
CREATE OR REPLACE FUNCTION public.reserve_portfolio_crm_general_mail(p_id uuid, p_actor uuid, p_recipient text, p_subject text, p_body text, p_reply uuid, p_sender text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare target_id uuid; declare prior public.portfolio_crm_mail%rowtype; declare address text; declare n int; declare original_recipients text[];
begin
 if current_user<>'service_role' then raise exception 'forbidden'; end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden'); end if;
 if p_sender is null or p_sender not in ('hola@christianarleo.com','correo@christianarleo.com') then return jsonb_build_object('status','invalid_sender');end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 address=lower(btrim(p_recipient));
 if address is null or char_length(address)>254 or address !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then return jsonb_build_object('status','invalid_email');end if;
 if p_reply is not null then
  select recipients into original_recipients from public.portfolio_crm_inbound where id=p_reply and lower(btrim(sender))=address;
  if not found then return jsonb_build_object('status','invalid_reply');end if;
  if (('hola@christianarleo.com'=ANY(original_recipients)) IS TRUE) <> (('correo@christianarleo.com'=ANY(original_recipients)) IS TRUE)
     and (p_sender=ANY(original_recipients)) IS NOT TRUE then return jsonb_build_object('status','sender_mismatch');end if;
 end if;

 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
  if prior.actor_id is distinct from p_actor or prior.sender is distinct from p_sender or prior.context<>'general' or lower(prior.recipient)<>address or prior.subject<>p_subject or prior.body<>p_body or prior.in_reply_to is distinct from p_reply then return jsonb_build_object('status','conflict');end if;
  return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 select count(*) into n from public.portfolio_cv_leads where lower(btrim(email))=address;
 if n=1 then select id into target_id from public.portfolio_cv_leads where lower(btrim(email))=address;end if;
 if exists(select 1 from public.portfolio_crm_mail where lower(recipient)=address and status in ('pending','uncertain') and created_at>clock_timestamp()-interval '24 hours') then return jsonb_build_object('status','uncertain_previous');end if;
 if exists(select 1 from public.portfolio_crm_mail where lower(recipient)=address and sender=p_sender and subject=p_subject and body=p_body and status='accepted' and created_at>clock_timestamp()-interval '10 minutes') then return jsonb_build_object('status','duplicate');end if;
 if (select count(*) from public.portfolio_crm_mail where created_at>clock_timestamp()-interval '24 hours')>=90 then return jsonb_build_object('status','limit');end if;
 insert into public.portfolio_crm_mail(id,lead_id,actor_id,recipient,sender,subject,body,context,in_reply_to) values(p_id,target_id,p_actor,address,p_sender,p_subject,p_body,'general',p_reply);
 return jsonb_build_object('status','reserved','recipient',address,'sender',p_sender);
end $function$;
revoke all on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_portfolio_crm_general_mail(uuid,uuid,text,text,text,uuid,text) to service_role;
CREATE OR REPLACE FUNCTION public.reserve_portfolio_crm_mail(p_id uuid, p_lead uuid, p_actor uuid, p_subject text, p_body text, p_context text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare target public.portfolio_cv_leads%rowtype;
declare prior public.portfolio_crm_mail%rowtype;
begin
 if current_user<>'service_role' then raise exception 'forbidden'; end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
   if prior.lead_id<>p_lead or prior.actor_id<>p_actor then return jsonb_build_object('status','conflict'); end if;
   return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 select * into target from public.portfolio_cv_leads where id=p_lead;
 if not found then return jsonb_build_object('status','unavailable'); end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden'); end if;
 if target.contact_preference='empresa_contacta' and target.contact_override_at is null then return jsonb_build_object('status','contact_blocked'); end if;
 if (p_context='rejection' and target.decision_status<>'rechazada') or (p_context='followup' and target.decision_status<>'avanzar') then return jsonb_build_object('status','decision_changed'); end if;
 if target.email !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then return jsonb_build_object('status','invalid_email'); end if;
 if (select count(*) from public.portfolio_crm_mail where created_at>clock_timestamp()-interval '24 hours')>=90 then return jsonb_build_object('status','limit'); end if;
 if exists(select 1 from public.portfolio_crm_mail where lead_id=p_lead and status in ('pending','uncertain') and created_at>clock_timestamp()-interval '24 hours') then return jsonb_build_object('status','uncertain_previous'); end if;
 if exists(select 1 from public.portfolio_crm_mail where lead_id=p_lead and subject=p_subject and body=p_body and status='accepted' and created_at>clock_timestamp()-interval '10 minutes') then return jsonb_build_object('status','duplicate'); end if;
 insert into public.portfolio_crm_mail(id,lead_id,actor_id,recipient,sender,subject,body,context) values(p_id,p_lead,p_actor,target.email,'hola@christianarleo.com',p_subject,p_body,p_context);
 return jsonb_build_object('status','reserved','recipient',target.email);
end $function$;
revoke all on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.reserve_portfolio_crm_mail(p_id uuid, p_lead uuid, p_actor uuid, p_subject text, p_body text, p_context text, p_sender text, p_reply uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare target public.portfolio_cv_leads%rowtype;
declare prior public.portfolio_crm_mail%rowtype;
declare original_recipients text[];
declare address text;
begin
 if current_user<>'service_role' then raise exception 'forbidden'; end if;
 if not exists(select 1 from public.portfolio_cv_admins where user_id=p_actor) then return jsonb_build_object('status','forbidden');end if;
 if p_sender is null or p_sender not in ('hola@christianarleo.com','correo@christianarleo.com') then return jsonb_build_object('status','invalid_sender');end if;
 if p_context is null or p_context not in ('rejection','followup') then return jsonb_build_object('status','invalid');end if;
 perform pg_advisory_xact_lock(120039871,20261127);
 select * into prior from public.portfolio_crm_mail where id=p_id;
 if found then
   if prior.lead_id is distinct from p_lead or prior.actor_id is distinct from p_actor or prior.sender is distinct from p_sender or prior.subject is distinct from p_subject or prior.body is distinct from p_body or prior.context is distinct from p_context or prior.in_reply_to is distinct from p_reply then return jsonb_build_object('status','conflict'); end if;
   return jsonb_build_object('status',prior.status,'existing',true);
 end if;
 select * into target from public.portfolio_cv_leads where id=p_lead;
 if not found then return jsonb_build_object('status','unavailable'); end if;

 if target.contact_preference='empresa_contacta' and target.contact_override_at is null then return jsonb_build_object('status','contact_blocked'); end if;
 if (p_context='rejection' and target.decision_status is distinct from 'rechazada') or (p_context='followup' and target.decision_status is distinct from 'avanzar') then return jsonb_build_object('status','decision_changed'); end if;
 address=lower(btrim(target.email));
 if address is null or char_length(address)>254 or address !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then return jsonb_build_object('status','invalid_email');end if;
 if p_reply is not null then
  select recipients into original_recipients from public.portfolio_crm_inbound where id=p_reply and lower(btrim(sender))=address and lead_id=p_lead;
  if not found then return jsonb_build_object('status','invalid_reply');end if;
  if (('hola@christianarleo.com'=ANY(original_recipients)) IS TRUE) <> (('correo@christianarleo.com'=ANY(original_recipients)) IS TRUE)
     and (p_sender=ANY(original_recipients)) IS NOT TRUE then return jsonb_build_object('status','sender_mismatch');end if;
 end if;

 if exists(select 1 from public.portfolio_crm_mail where (lead_id=p_lead or lower(recipient)=address) and status in ('pending','uncertain') and created_at>clock_timestamp()-interval '24 hours') then return jsonb_build_object('status','uncertain_previous'); end if;
 if exists(select 1 from public.portfolio_crm_mail where lower(recipient)=address and sender=p_sender and subject=p_subject and body=p_body and status='accepted' and created_at>clock_timestamp()-interval '10 minutes') then return jsonb_build_object('status','duplicate'); end if;
 if (select count(*) from public.portfolio_crm_mail where created_at>clock_timestamp()-interval '24 hours')>=90 then return jsonb_build_object('status','limit'); end if;
 insert into public.portfolio_crm_mail(id,lead_id,actor_id,recipient,sender,subject,body,context,in_reply_to) values(p_id,p_lead,p_actor,address,p_sender,p_subject,p_body,p_context,p_reply);
 return jsonb_build_object('status','reserved','recipient',address,'sender',p_sender);
end $function$;
revoke all on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_portfolio_crm_mail(uuid,uuid,uuid,text,text,text,text,uuid) to service_role;
