-- QA-003 / 06.1.6.B — REVIEW ONLY. Never auto-apply to a connected project.
-- First slice: DB invariants, register/promote/link and reversible archive.
-- Storage upload and unknown-result recovery still need an orchestrator.
BEGIN;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.portfolio_cv_documents WHERE ruc <> upper(btrim(regexp_replace(ruc,'[[:space:]]+',' ','g'))))
 OR EXISTS (SELECT 1 FROM public.portfolio_cv_leads WHERE ruc IS NOT NULL AND ruc <> upper(btrim(regexp_replace(ruc,'[[:space:]]+',' ','g')))) THEN
  RAISE EXCEPTION 'company_id_normalization_review_required';
 END IF;
 IF EXISTS (SELECT 1 FROM public.portfolio_cv_documents WHERE is_main GROUP BY ruc HAVING count(*)>1) THEN RAISE EXCEPTION 'duplicate_main_preflight'; END IF;
 IF EXISTS (SELECT 1 FROM public.portfolio_cv_leads l JOIN public.portfolio_cv_documents d ON d.id=l.cv_document_id WHERE l.ruc IS DISTINCT FROM d.ruc) THEN RAISE EXCEPTION 'cross_company_preflight'; END IF;
END $$;
CREATE UNIQUE INDEX portfolio_cv_one_main_review_idx ON public.portfolio_cv_documents(ruc) WHERE is_main;

CREATE FUNCTION public.cga_cv_require_admin_review() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF current_user <> 'authenticated' OR auth.uid() IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.portfolio_cv_admins a WHERE a.user_id=auth.uid() AND lower(a.approved_email)=lower(auth.jwt()->>'email')
 ) THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
END $$;

CREATE FUNCTION public.cga_cv_register_review(p_id uuid,p_ruc text,p_company text,p_role text,p_filename text,p_main boolean,p_expiry timestamptz,p_lead uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d public.portfolio_cv_documents%ROWTYPE; l public.portfolio_cv_leads%ROWTYPE; path text;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 IF p_id IS NULL OR p_ruc IS NULL OR char_length(p_ruc) NOT BETWEEN 1 AND 64
 OR p_ruc<>upper(btrim(regexp_replace(p_ruc,'[[:space:]]+',' ','g')))
 OR p_company IS NULL OR char_length(p_company) NOT BETWEEN 2 AND 140
 OR p_role IS NULL OR char_length(p_role) NOT BETWEEN 1 AND 180
 OR p_filename IS NULL OR char_length(p_filename) NOT BETWEEN 5 AND 255 OR lower(right(p_filename,4))<>'.pdf'
 OR p_main IS NULL OR (p_expiry IS NOT NULL AND p_expiry<=now()) THEN RAISE EXCEPTION 'invalid_document' USING ERRCODE='22023'; END IF;
 path:='companies/'||p_id::text||'.pdf';
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||p_ruc,0));
 SELECT * INTO d FROM public.portfolio_cv_documents WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
  IF d.ruc IS DISTINCT FROM p_ruc OR d.storage_path IS DISTINCT FROM path OR d.company_name IS DISTINCT FROM p_company OR d.role_name IS DISTINCT FROM p_role OR d.original_filename IS DISTINCT FROM p_filename OR d.expires_at IS DISTINCT FROM p_expiry THEN RAISE EXCEPTION 'operation_conflict'; END IF;
  IF NOT d.is_active OR (p_lead IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.portfolio_cv_leads WHERE id=p_lead AND ruc=p_ruc AND cv_document_id=p_id)) THEN RAISE EXCEPTION 'operation_conflict'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=path) THEN RAISE EXCEPTION 'object_missing'; END IF;
  RETURN p_id; -- existing result; never re-promote or overwrite a newer association
 END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=path) THEN RAISE EXCEPTION 'object_missing'; END IF;
 IF p_lead IS NOT NULL THEN
  SELECT * INTO l FROM public.portfolio_cv_leads WHERE id=p_lead FOR UPDATE;
  IF NOT FOUND OR l.ruc IS DISTINCT FROM p_ruc THEN RAISE EXCEPTION 'invalid_association'; END IF;
  -- Do not replace a previous association implicitly.
  IF l.cv_document_id IS NOT NULL THEN RAISE EXCEPTION 'association_exists'; END IF;
 END IF;
 IF p_main THEN UPDATE public.portfolio_cv_documents SET is_main=false WHERE ruc=p_ruc AND is_main; END IF;
 INSERT INTO public.portfolio_cv_documents(id,ruc,company_name,role_name,original_filename,storage_path,is_main,is_active,expires_at,application_status)
 VALUES(p_id,p_ruc,p_company,p_role,p_filename,path,p_main,true,p_expiry,'preparado');
 IF p_lead IS NOT NULL THEN
  UPDATE public.portfolio_cv_leads SET cv_document_id=p_id WHERE id=p_lead AND ruc=p_ruc;
  IF NOT FOUND THEN RAISE EXCEPTION 'association_failed'; END IF;
 END IF;
 RETURN p_id;
END $$;

CREATE FUNCTION public.cga_cv_promote_review(p_id uuid,p_ruc text) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d public.portfolio_cv_documents%ROWTYPE;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 IF p_ruc IS NULL THEN RAISE EXCEPTION 'invalid_company'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||p_ruc,0));
 SELECT * INTO d FROM public.portfolio_cv_documents WHERE id=p_id AND ruc=p_ruc FOR UPDATE;
 IF NOT FOUND OR NOT d.is_active OR (d.expires_at IS NOT NULL AND d.expires_at<=now()) THEN RAISE EXCEPTION 'unavailable_document'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=d.storage_path) THEN RAISE EXCEPTION 'object_missing'; END IF;
 UPDATE public.portfolio_cv_documents SET is_main=false WHERE ruc=p_ruc AND is_main AND id<>p_id;
 UPDATE public.portfolio_cv_documents SET is_main=true WHERE id=p_id AND ruc=p_ruc;
 IF NOT FOUND THEN RAISE EXCEPTION 'promotion_failed'; END IF;
 RETURN p_id;
END $$;

CREATE FUNCTION public.cga_cv_link_review(p_lead uuid,p_id uuid,p_ruc text,p_expected uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d public.portfolio_cv_documents%ROWTYPE; l public.portfolio_cv_leads%ROWTYPE;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 IF p_ruc IS NULL THEN RAISE EXCEPTION 'invalid_company'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||p_ruc,0));
 SELECT * INTO d FROM public.portfolio_cv_documents WHERE id=p_id AND ruc=p_ruc FOR UPDATE;
 IF NOT FOUND OR NOT d.is_active OR (d.expires_at IS NOT NULL AND d.expires_at<=now()) THEN RAISE EXCEPTION 'unavailable_document'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='cv-personalizados' AND name=d.storage_path) THEN RAISE EXCEPTION 'object_missing'; END IF;
 SELECT * INTO l FROM public.portfolio_cv_leads WHERE id=p_lead AND ruc=p_ruc FOR UPDATE;
 IF NOT FOUND OR l.cv_document_id IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'association_conflict'; END IF;
 UPDATE public.portfolio_cv_leads SET cv_document_id=p_id WHERE id=p_lead AND ruc=p_ruc;
 IF NOT FOUND THEN RAISE EXCEPTION 'association_failed'; END IF;
 RETURN p_id;
END $$;

CREATE FUNCTION public.cga_cv_archive_review(p_id uuid,p_ruc text) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE d public.portfolio_cv_documents%ROWTYPE;
BEGIN
 PERFORM public.cga_cv_require_admin_review();
 IF p_ruc IS NULL THEN RAISE EXCEPTION 'invalid_company'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cga-cv:'||p_ruc,0));
 SELECT * INTO d FROM public.portfolio_cv_documents WHERE id=p_id AND ruc=p_ruc FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'unavailable_document'; END IF;
 IF EXISTS(SELECT 1 FROM public.portfolio_cv_leads WHERE cv_document_id=p_id) THEN RAISE EXCEPTION 'document_linked'; END IF;
 UPDATE public.portfolio_cv_documents SET is_active=false,is_main=false WHERE id=p_id AND ruc=p_ruc;
 IF NOT FOUND THEN RAISE EXCEPTION 'archive_failed'; END IF;
 RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION public.cga_cv_require_admin_review(),public.cga_cv_register_review(uuid,text,text,text,text,boolean,timestamptz,uuid),public.cga_cv_promote_review(uuid,text),public.cga_cv_link_review(uuid,uuid,text,uuid),public.cga_cv_archive_review(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cga_cv_require_admin_review(),public.cga_cv_register_review(uuid,text,text,text,text,boolean,timestamptz,uuid),public.cga_cv_promote_review(uuid,text),public.cga_cv_link_review(uuid,uuid,text,uuid),public.cga_cv_archive_review(uuid,text) TO authenticated;
COMMIT;
