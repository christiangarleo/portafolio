\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'cga_cv_qa' THEN RAISE EXCEPTION 'isolated test database required'; END IF; END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('email',current_setting('request.jwt.claim.email',true)) $$;
CREATE TABLE public.portfolio_cv_admins(user_id uuid PRIMARY KEY,approved_email text NOT NULL);
CREATE TABLE public.portfolio_cv_documents(
 id uuid PRIMARY KEY,ruc varchar(64) NOT NULL,company_name text NOT NULL CHECK(char_length(company_name) BETWEEN 2 AND 140),
 role_name text NOT NULL,original_filename text NOT NULL,storage_path text UNIQUE NOT NULL,is_main boolean NOT NULL DEFAULT true,
 is_active boolean NOT NULL DEFAULT true,expires_at timestamptz,application_status text NOT NULL DEFAULT 'preparado');
CREATE TABLE public.portfolio_cv_leads(id uuid PRIMARY KEY,ruc varchar(64),cv_document_id uuid REFERENCES public.portfolio_cv_documents(id) ON DELETE SET NULL);
CREATE TABLE storage.objects(bucket_id text NOT NULL,name text NOT NULL,PRIMARY KEY(bucket_id,name));
INSERT INTO public.portfolio_cv_admins VALUES('00000000-0000-4000-8000-000000000001','admin@example.invalid');
INSERT INTO public.portfolio_cv_documents VALUES('00000000-0000-4000-8000-000000000011','QA-A','Empresa A','Puesto A','a.pdf','companies/a.pdf',true,true,NULL,'preparado'),('00000000-0000-4000-8000-000000000012','QA-B','Empresa B','Puesto B','b.pdf','companies/b.pdf',true,true,NULL,'preparado');
INSERT INTO public.portfolio_cv_leads VALUES('00000000-0000-4000-8000-000000000021','QA-A',NULL),('00000000-0000-4000-8000-000000000022','QA-B',NULL);
INSERT INTO storage.objects VALUES('cv-personalizados','companies/a.pdf'),('cv-personalizados','companies/b.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000031.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000032.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000033.pdf');
GRANT USAGE ON SCHEMA public,auth,storage TO authenticated;
GRANT SELECT ON public.portfolio_cv_admins,storage.objects TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.portfolio_cv_documents TO authenticated;
GRANT SELECT,UPDATE ON public.portfolio_cv_leads TO authenticated;
ALTER TABLE public.portfolio_cv_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_cv_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_cv_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_admin ON public.portfolio_cv_admins FOR SELECT TO authenticated USING(user_id=auth.uid() AND lower(approved_email)=lower(auth.jwt()->>'email'));
CREATE POLICY admin_docs ON public.portfolio_cv_documents TO authenticated USING(EXISTS(SELECT 1 FROM public.portfolio_cv_admins WHERE user_id=auth.uid())) WITH CHECK(EXISTS(SELECT 1 FROM public.portfolio_cv_admins WHERE user_id=auth.uid()));
CREATE POLICY admin_leads ON public.portfolio_cv_leads TO authenticated USING(EXISTS(SELECT 1 FROM public.portfolio_cv_admins WHERE user_id=auth.uid())) WITH CHECK(EXISTS(SELECT 1 FROM public.portfolio_cv_admins WHERE user_id=auth.uid()));
CREATE POLICY admin_storage ON storage.objects FOR SELECT TO authenticated USING(bucket_id='cv-personalizados' AND EXISTS(SELECT 1 FROM public.portfolio_cv_admins WHERE user_id=auth.uid()));
-- Failure injection only in synthetic database: reject registration after old principal is demoted.
ALTER TABLE public.portfolio_cv_documents ADD CONSTRAINT fixture_injected_error CHECK(role_name<>'INJECT_FAIL');
