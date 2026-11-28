\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'cga_cv_qa' THEN RAISE EXCEPTION 'isolated test database required'; END IF; END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('request.jwt.claim.email','admin@example.invalid',false);
DO $$
DECLARE n uuid:='00000000-0000-4000-8000-000000000041'; m uuid:='00000000-0000-4000-8000-000000000042'; z uuid:='00000000-0000-4000-8000-000000000043'; h text:=repeat('a',64);
BEGIN
 PERFORM public.cga_cv_begin_upload_review(n,'QA-A','Empresa A','Recovery','a.pdf',true,NULL,NULL,1024,h);
 PERFORM public.cga_cv_begin_upload_review(n,'QA-A','Empresa A','Recovery','a.pdf',true,NULL,NULL,1024,h);
 IF (SELECT count(*) FROM public.cga_cv_upload_intents_review WHERE id=n)<>1 THEN RAISE EXCEPTION 'duplicate_intent'; END IF;
 RAISE NOTICE 'PASS immutable intent retry';
 BEGIN PERFORM public.cga_cv_begin_upload_review(n,'QA-A','Empresa A','Recovery','a.pdf',true,NULL,NULL,1024,repeat('b',64)); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'intent_conflict' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS different payload rejected';
 IF public.cga_cv_recovery_status_review(n)->>'status'<>'object_missing' THEN RAISE EXCEPTION 'missing_status'; END IF;
 BEGIN PERFORM public.cga_cv_finalize_upload_review(n); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'recovery_object_missing' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS no metadata registration without object';
 PERFORM public.cga_cv_begin_upload_review(m,'QA-B','Empresa B','Recovery','b.pdf',false,NULL,NULL,1024,h);
 PERFORM public.cga_cv_begin_upload_review(z,'QA-B','Empresa B','Recovery','c.pdf',false,NULL,NULL,1024,h);
 BEGIN UPDATE public.cga_cv_upload_intents_review SET sha256=repeat('b',64) WHERE id=n; RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS intent immutable for authenticated';
END $$;
RESET ROLE;
-- Fixture simulates only Storage metadata arrival, not real binary storage.
INSERT INTO storage.objects VALUES('cv-personalizados','companies/00000000-0000-4000-8000-000000000041.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000042.pdf'),('cv-personalizados','companies/00000000-0000-4000-8000-000000000043.pdf');
SET ROLE authenticated;
DO $$
DECLARE n uuid:='00000000-0000-4000-8000-000000000041'; m uuid:='00000000-0000-4000-8000-000000000042'; z uuid:='00000000-0000-4000-8000-000000000043'; prior uuid:='00000000-0000-4000-8000-000000000011'; other uuid:='00000000-0000-4000-8000-000000000032';
BEGIN
 IF public.cga_cv_recovery_status_review(n)->>'status'<>'object_present' THEN RAISE EXCEPTION 'present_status'; END IF;
 RAISE NOTICE 'PASS interrupted upload detectable';
 IF (SELECT is_main FROM public.portfolio_cv_documents WHERE id=prior) THEN PERFORM public.cga_cv_promote_review(other,'QA-A'); ELSE PERFORM public.cga_cv_promote_review(prior,'QA-A'); END IF;
 IF public.cga_cv_recovery_status_review(n)->>'status'<>'main_conflict' THEN RAISE EXCEPTION 'stale_main_not_detected'; END IF;
 BEGIN PERFORM public.cga_cv_finalize_upload_review(n); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'recovery_main_conflict' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS recovery cannot displace newer main';
 PERFORM public.cga_cv_finalize_upload_review(m);
 IF public.cga_cv_recovery_status_review(m)->>'status'<>'registered' THEN RAISE EXCEPTION 'not_registered'; END IF;
 IF public.cga_cv_finalize_upload_review(m)<>m THEN RAISE EXCEPTION 'not_idempotent'; END IF;
 RAISE NOTICE 'PASS committed result recovered after response loss';
 PERFORM public.cga_cv_archive_review(m,'QA-B');
 IF public.cga_cv_recovery_status_review(m)->>'status'<>'archived' THEN RAISE EXCEPTION 'archive_not_visible'; END IF;
 BEGIN PERFORM public.cga_cv_finalize_upload_review(m); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'recovery_archived' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS recovery never resurrects archived document';
 PERFORM public.cga_cv_finalize_upload_review(z);
END $$;
RESET ROLE;
DELETE FROM storage.objects WHERE bucket_id='cv-personalizados' AND name='companies/00000000-0000-4000-8000-000000000043.pdf';
SET ROLE authenticated;
DO $$ BEGIN
 IF public.cga_cv_recovery_status_review('00000000-0000-4000-8000-000000000043')->>'status'<>'document_missing_object' THEN RAISE EXCEPTION 'broken_reference_hidden'; END IF;
 RAISE NOTICE 'PASS missing registered object flagged';
END $$;
SELECT set_config('request.jwt.claim.email','wrong@example.invalid',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.cga_cv_upload_intents_review) THEN RAISE EXCEPTION 'intent_rls_failed'; END IF;
 BEGIN PERFORM public.cga_cv_recovery_status_review('00000000-0000-4000-8000-000000000041'); RAISE EXCEPTION 'expected failure'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS nonapproved user cannot see intents';
END $$;
RESET ROLE;
DO $$ BEGIN IF has_function_privilege('anon','public.cga_cv_finalize_upload_review(uuid)','EXECUTE') THEN RAISE EXCEPTION 'anon execute'; END IF; RAISE NOTICE 'PASS anonymous recovery blocked'; END $$;
