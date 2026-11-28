-- REVIEW ONLY, requires cv-integrity.review.sql. Never apply automatically.
BEGIN;
-- Durable, immutable intent is required to distinguish abandoned uploads from
-- confirmed registrations after a reload/timeout. No file content is stored here.
CREATE TABLE public.cga_cv_upload_intents_review (
 id uuid PRIMARY KEY,
 actor_id uuid NOT NULL,
 ruc text NOT NULL CHECK(char_length(ruc) BETWEEN 1 AND 64 AND ruc=upper(btrim(regexp_replace(ruc,'[[:space:]]+',' ','g')))),
 company_name text NOT NULL CHECK(char_length(company_name) BETWEEN 2 AND 140),
 role_name text NOT NULL CHECK(char_length(role_name) BETWEEN 1 AND 180),
 original_filename text NOT NULL CHECK(char_length(original_filename) BETWEEN 5 AND 255 AND lower(right(original_filename,4))='.pdf'),
 main_policy text NOT NULL CHECK(main_policy IN ('replace','no','if_missing')),
 expected_main uuid,
 application_status text NOT NULL CHECK(application_status IN ('preparado','postulado','en_proceso','finalizado')),
 expected_document_id uuid,
 expires_at timestamptz,
 lead_id uuid,
 byte_size integer NOT NULL CHECK(byte_size BETWEEN 1024 AND 31457280),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cga_cv_upload_intents_review ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cga_cv_upload_intents_review FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.cga_cv_upload_intents_review TO authenticated;
CREATE POLICY cv_intent_read_review ON public.cga_cv_upload_intents_review FOR SELECT TO authenticated
 USING(actor_id=auth.uid() AND EXISTS(SELECT 1 FROM public.portfolio_cv_admins a WHERE a.user_id=auth.uid() AND lower(a.approved_email)=lower(auth.jwt()->>'email')));
CREATE POLICY cv_intent_create_review ON public.cga_cv_upload_intents_review FOR INSERT TO authenticated
 WITH CHECK(actor_id=auth.uid() AND EXISTS(SELECT 1 FROM public.portfolio_cv_admins a WHERE a.user_id=auth.uid() AND lower(a.approved_email)=lower(auth.jwt()->>'email')));
CREATE FUNCTION public.cga_cv_begin_upload_review(p_id uuid,p_ruc text,p_company text,p_role text,p_filename text,p_main_policy text,p_expiry timestamptz,p_lead uuid,p_size integer,p_sha text,p_application_status text,p_expected_document uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE i public.cga_cv_upload_intents_review%ROWTYPE; m uuid; l public.portfolio_cv_leads%ROWTYPE;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 IF p_id IS NULL OR p_ruc IS NULL OR p_main_policy IS NULL OR p_main_policy NOT IN ('replace','no','if_missing') OR p_application_status IS NULL OR p_application_status NOT IN ('preparado','postulado','en_proceso','finalizado') OR (p_lead IS NULL AND p_expected_document IS NOT NULL) THEN RAISE EXCEPTION 'invalid_intent'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||p_ruc,0));
 SELECT * INTO i FROM public.cga_cv_upload_intents_review WHERE id=p_id;
 IF FOUND THEN
  IF i.ruc IS DISTINCT FROM p_ruc OR i.company_name IS DISTINCT FROM p_company OR i.role_name IS DISTINCT FROM p_role OR i.original_filename IS DISTINCT FROM p_filename OR i.main_policy IS DISTINCT FROM p_main_policy OR i.application_status IS DISTINCT FROM p_application_status OR i.expected_document_id IS DISTINCT FROM p_expected_document OR i.expires_at IS DISTINCT FROM p_expiry OR i.lead_id IS DISTINCT FROM p_lead OR i.byte_size IS DISTINCT FROM p_size OR i.sha256 IS DISTINCT FROM p_sha THEN RAISE EXCEPTION 'intent_conflict'; END IF;
  RETURN p_id;
 END IF;
 IF p_expiry IS NOT NULL AND p_expiry<=now() THEN RAISE EXCEPTION 'invalid_expiry'; END IF;
 IF EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=p_id OR storage_path='companies/'||p_id::text||'.pdf')
 OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name='companies/'||p_id::text||'.pdf') THEN RAISE EXCEPTION 'identity_in_use'; END IF;
 IF p_lead IS NOT NULL THEN
  SELECT * INTO l FROM public.portfolio_cv_leads WHERE id=p_lead AND ruc=p_ruc FOR UPDATE;
  IF NOT FOUND OR l.cv_document_id IS DISTINCT FROM p_expected_document THEN RAISE EXCEPTION 'association_conflict'; END IF;
  IF p_expected_document IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=p_expected_document AND ruc=p_ruc) THEN RAISE EXCEPTION 'association_conflict'; END IF;
 END IF;
 SELECT id INTO m FROM public.portfolio_cv_documents WHERE ruc=p_ruc AND is_main;
 INSERT INTO public.cga_cv_upload_intents_review(id,actor_id,ruc,company_name,role_name,original_filename,main_policy,expected_main,application_status,expected_document_id,expires_at,lead_id,byte_size,sha256)
 VALUES(p_id,auth.uid(),p_ruc,p_company,p_role,p_filename,p_main_policy,m,p_application_status,p_expected_document,p_expiry,p_lead,p_size,p_sha);
 RETURN p_id;
END $$;

-- Compatibility wrapper for earlier isolated suites; delegates to the single intent implementation.
CREATE FUNCTION public.cga_cv_begin_upload_review(p_id uuid,p_ruc text,p_company text,p_role text,p_filename text,p_main boolean,p_expiry timestamptz,p_lead uuid,p_size integer,p_sha text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $
 SELECT public.cga_cv_begin_upload_review(p_id,p_ruc,p_company,p_role,p_filename,CASE WHEN p_main THEN 'replace' WHEN NOT p_main THEN 'no' ELSE NULL END,p_expiry,p_lead,p_size,p_sha,'preparado',NULL::uuid);
$;

CREATE FUNCTION public.cga_cv_recovery_status_review(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE i public.cga_cv_upload_intents_review%ROWTYPE; d public.portfolio_cv_documents%ROWTYPE; l public.portfolio_cv_leads%ROWTYPE; present boolean; m uuid; path text; state text;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 SELECT * INTO i FROM public.cga_cv_upload_intents_review WHERE id=p_id;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','intent_missing'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||i.ruc,0));
 path:='companies/'||i.id::text||'.pdf';
 SELECT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=path) INTO present;
 SELECT * INTO d FROM public.portfolio_cv_documents WHERE id=i.id;
 IF FOUND THEN
  IF d.storage_path IS DISTINCT FROM path OR d.ruc IS DISTINCT FROM i.ruc THEN state:='conflict';
  ELSIF NOT present THEN state:='document_missing_object';
  ELSIF NOT d.is_active THEN state:='archived';
  ELSIF d.expires_at IS NOT NULL AND d.expires_at<=now() THEN state:='expired';
  ELSE state:='registered'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE storage_path=path) THEN state:='conflict';
  ELSE
   SELECT id INTO m FROM public.portfolio_cv_documents WHERE ruc=i.ruc AND is_main;
   IF i.main_policy='replace' AND m IS DISTINCT FROM i.expected_main THEN state:='main_conflict';
   ELSIF i.expires_at IS NOT NULL AND i.expires_at<=now() THEN state:='expired';
   ELSIF i.lead_id IS NOT NULL THEN
    SELECT * INTO l FROM public.portfolio_cv_leads WHERE id=i.lead_id AND ruc=i.ruc;
    IF NOT FOUND OR l.cv_document_id IS DISTINCT FROM i.expected_document_id THEN state:='association_conflict'; END IF;
   END IF;
   IF state IS NULL THEN state:=CASE WHEN present THEN 'object_present' ELSE 'object_missing' END; END IF;
  END IF;
 END IF;
 RETURN jsonb_build_object('status',state,'id',i.id,'path',path,'byte_size',i.byte_size,'sha256',i.sha256);
END $$;

-- Metadata guard only: the trusted adapter must verify actual bytes before calling.
-- Not suitable for direct production browser use; privilege cutover is pending.
CREATE FUNCTION public.cga_cv_finalize_upload_review(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE i public.cga_cv_upload_intents_review%ROWTYPE; state text; l public.portfolio_cv_leads%ROWTYPE; m uuid; promote boolean; object_path text;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 SELECT * INTO i FROM public.cga_cv_upload_intents_review WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'intent_missing'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||i.ruc,0));
 state:=public.cga_cv_recovery_status_review(p_id)->>'status';
 IF state='registered' THEN RETURN p_id; END IF;
 IF state<>'object_present' THEN RAISE EXCEPTION 'recovery_%',state; END IF;
 -- Recheck under the same company lock; lock the association row before mutation.
 IF i.lead_id IS NOT NULL THEN
  SELECT * INTO l FROM public.portfolio_cv_leads WHERE id=i.lead_id AND ruc=i.ruc FOR UPDATE;
  IF NOT FOUND OR l.cv_document_id IS DISTINCT FROM i.expected_document_id THEN RAISE EXCEPTION 'association_conflict'; END IF;
 END IF;
 SELECT id INTO m FROM public.portfolio_cv_documents WHERE ruc=i.ruc AND is_main;
 IF i.main_policy='replace' AND m IS DISTINCT FROM i.expected_main THEN RAISE EXCEPTION 'main_conflict'; END IF;
 promote:=i.main_policy='replace' OR (i.main_policy='if_missing' AND m IS NULL);
 object_path:='companies/'||i.id::text||'.pdf';
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=object_path) THEN RAISE EXCEPTION 'object_missing'; END IF;
 IF promote THEN UPDATE public.portfolio_cv_documents SET is_main=false WHERE ruc=i.ruc AND is_main; END IF;
 INSERT INTO public.portfolio_cv_documents(id,ruc,company_name,role_name,original_filename,storage_path,is_main,is_active,expires_at,application_status)
 VALUES(i.id,i.ruc,i.company_name,i.role_name,i.original_filename,object_path,promote,true,i.expires_at,i.application_status);
 IF i.lead_id IS NOT NULL THEN
  UPDATE public.portfolio_cv_leads SET cv_document_id=i.id WHERE id=i.lead_id AND ruc=i.ruc AND cv_document_id IS NOT DISTINCT FROM i.expected_document_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'association_conflict'; END IF;
 END IF;
 RETURN i.id;
END $$;
REVOKE ALL ON FUNCTION public.cga_cv_begin_upload_review(uuid,text,text,text,text,boolean,timestamptz,uuid,integer,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,text,timestamptz,uuid,integer,text,text,uuid),public.cga_cv_recovery_status_review(uuid),public.cga_cv_finalize_upload_review(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cga_cv_begin_upload_review(uuid,text,text,text,text,boolean,timestamptz,uuid,integer,text),public.cga_cv_begin_upload_review(uuid,text,text,text,text,text,timestamptz,uuid,integer,text,text,uuid),public.cga_cv_recovery_status_review(uuid),public.cga_cv_finalize_upload_review(uuid) TO authenticated;
COMMIT;
