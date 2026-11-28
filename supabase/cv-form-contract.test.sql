\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'cga_cv_qa' THEN RAISE EXCEPTION 'isolated test database required'; END IF; END $$;
-- Fresh company and two leads, no collision with existing integration tests.
INSERT INTO public.portfolio_cv_leads VALUES('00000000-0000-4000-8000-000000000061','QA-C',NULL),('00000000-0000-4000-8000-000000000062','QA-C',NULL);
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('request.jwt.claim.email','admin@example.invalid',false);
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000071'; b uuid:='00000000-0000-4000-8000-000000000072'; c uuid:='00000000-0000-4000-8000-000000000073'; d uuid:='00000000-0000-4000-8000-000000000074'; l uuid:='00000000-0000-4000-8000-000000000061'; h text:=repeat('c',64);
BEGIN
 PERFORM public.cga_cv_begin_upload_review(a,'QA-C','Empresa C','Primero','a.pdf','if_missing','2099-01-01T10:00:00Z',l,1024,h,'postulado',NULL);
 PERFORM public.cga_cv_begin_upload_review(b,'QA-C','Empresa C','Segundo','b.pdf','if_missing',NULL,NULL,1024,h,'en_proceso',NULL);
 BEGIN PERFORM public.cga_cv_begin_upload_review(a,'QA-C','Empresa C','Primero','a.pdf','if_missing','2099-01-01T10:00:00Z',l,1024,h,'finalizado',NULL); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'intent_conflict' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS status is immutable in upload intent';
END $$;
RESET ROLE;
INSERT INTO storage.objects VALUES('cv-personalizados','companies/00000000-0000-4000-8000-000000000071.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000072.pdf');
SET ROLE authenticated;
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000071'; b uuid:='00000000-0000-4000-8000-000000000072'; c uuid:='00000000-0000-4000-8000-000000000073'; d uuid:='00000000-0000-4000-8000-000000000074'; l uuid:='00000000-0000-4000-8000-000000000061'; h text:=repeat('c',64);
BEGIN
 PERFORM public.cga_cv_finalize_upload_review(a);
 IF NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=a AND is_main AND application_status='postulado' AND expires_at='2099-01-01T10:00:00Z') THEN RAISE EXCEPTION 'fields lost'; END IF;
 RAISE NOTICE 'PASS state expiry and first principal preserved';
 PERFORM public.cga_cv_finalize_upload_review(b);
 IF NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=b AND NOT is_main AND application_status='en_proceso') OR (SELECT count(*) FROM public.portfolio_cv_documents WHERE ruc='QA-C' AND is_main)<>1 THEN RAISE EXCEPTION 'if_missing overwrote main'; END IF;
 RAISE NOTICE 'PASS if_missing evaluated at commit';
 PERFORM public.cga_cv_begin_upload_review(c,'QA-C','Empresa C','Reemplazo','c.pdf','no',NULL,l,1024,h,'finalizado',a);
 PERFORM public.cga_cv_begin_upload_review(d,'QA-C','Empresa C','Reserva obsoleta','d.pdf','replace',NULL,l,1024,h,'preparado',a);
END $$;
RESET ROLE;
INSERT INTO storage.objects VALUES('cv-personalizados','companies/00000000-0000-4000-8000-000000000073.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000074.pdf');
SET ROLE authenticated;
DO $$
DECLARE a uuid:='00000000-0000-4000-8000-000000000071'; c uuid:='00000000-0000-4000-8000-000000000073'; d uuid:='00000000-0000-4000-8000-000000000074'; l uuid:='00000000-0000-4000-8000-000000000061';
BEGIN
 PERFORM public.cga_cv_finalize_upload_review(c);
 IF (SELECT cv_document_id FROM public.portfolio_cv_leads WHERE id=l) IS DISTINCT FROM c OR NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=c AND application_status='finalizado' AND NOT is_main) OR NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=a AND is_main) THEN RAISE EXCEPTION 'cas failed'; END IF;
 RAISE NOTICE 'PASS explicit expected association replaced atomically';
 IF public.cga_cv_recovery_status_review(d)->>'status'<>'association_conflict' THEN RAISE EXCEPTION 'stale association hidden'; END IF;
 BEGIN PERFORM public.cga_cv_finalize_upload_review(d); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'recovery_association_conflict' THEN RAISE; END IF; END;
 IF EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=d) OR NOT EXISTS(SELECT 1 FROM public.portfolio_cv_documents WHERE id=a AND is_main) THEN RAISE EXCEPTION 'stale reservation mutated'; END IF;
 RAISE NOTICE 'PASS stale association leaves principal and file untouched';
 IF public.cga_cv_finalize_upload_review(c)<>c THEN RAISE EXCEPTION 'retry failed'; END IF;
 RAISE NOTICE 'PASS idempotent compatibility finalization';
END $$;
RESET ROLE;
