-- QA ONLY: role boundary on the disposable fixture, never apply to Supabase.
\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'cga_cv_qa' THEN RAISE EXCEPTION 'isolated fixture required'; END IF; END $$;
BEGIN;
CREATE ROLE cga_cv_qa_worker NOLOGIN INHERIT;
GRANT authenticated TO cga_cv_qa_worker;
REVOKE INSERT,UPDATE,DELETE ON public.portfolio_cv_documents FROM authenticated;
REVOKE UPDATE ON public.portfolio_cv_leads FROM authenticated;
REVOKE ALL ON public.cga_cv_upload_intents_review FROM authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.portfolio_cv_documents TO cga_cv_qa_worker;
GRANT UPDATE ON public.portfolio_cv_leads TO cga_cv_qa_worker;
GRANT SELECT,INSERT ON public.cga_cv_upload_intents_review TO cga_cv_qa_worker;
-- In the fixture only, the filesystem adapter mirrors object presence.
-- In Supabase use Storage API; never write storage.objects using SQL.
GRANT INSERT ON storage.objects TO cga_cv_qa_worker;
CREATE POLICY fixture_worker_objects ON storage.objects FOR INSERT TO cga_cv_qa_worker WITH CHECK(bucket_id='cv-personalizados');
CREATE OR REPLACE FUNCTION public.cga_cv_require_admin_review() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF current_user<>'cga_cv_qa_worker' OR auth.uid() IS NULL OR NOT EXISTS(
 SELECT 1 FROM public.portfolio_cv_admins a WHERE a.user_id=auth.uid() AND lower(a.approved_email)=lower(auth.jwt()->>'email')
 ) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.cga_cv_require_admin_review(),public.cga_cv_register_review(uuid,text,text,text,text,boolean,timestamptz,uuid),public.cga_cv_promote_review(uuid,text),public.cga_cv_link_review(uuid,uuid,text,uuid),public.cga_cv_archive_review(uuid,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,boolean,timestamptz,uuid,integer,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,text,timestamptz,uuid,integer,text,text,uuid),public.cga_cv_recovery_status_review(uuid),public.cga_cv_finalize_upload_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cga_cv_require_admin_review(),public.cga_cv_register_review(uuid,text,text,text,text,boolean,timestamptz,uuid),public.cga_cv_promote_review(uuid,text),public.cga_cv_link_review(uuid,uuid,text,uuid),public.cga_cv_archive_review(uuid,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,boolean,timestamptz,uuid,integer,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,text,timestamptz,uuid,integer,text,text,uuid),public.cga_cv_recovery_status_review(uuid),public.cga_cv_finalize_upload_review(uuid) TO cga_cv_qa_worker;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.cga_cv_finalize_upload_review(uuid)','EXECUTE') OR has_function_privilege('anon','public.cga_cv_register_review(uuid,text,text,text,text,boolean,timestamptz,uuid)','EXECUTE') OR has_table_privilege('authenticated','public.portfolio_cv_documents','INSERT') OR has_table_privilege('authenticated','public.portfolio_cv_leads','UPDATE') OR has_table_privilege('authenticated','public.cga_cv_upload_intents_review','INSERT') OR pg_has_role('authenticated','cga_cv_qa_worker','MEMBER') THEN RAISE EXCEPTION 'boundary failed'; END IF;
 RAISE NOTICE 'PASS fixture browser role cannot bypass worker';
END $$;
COMMIT;
