\set ON_ERROR_STOP on
-- REVIEW ONLY: hard-stop preflight, no downgrade or DDL. A successful
-- read-only check is not permission to execute a subsequent destructive action.
begin isolation level repeatable read read only;
\ir crm-mail-i00-rollback-preflight.sql
\gset
\if :no_catalog_blockers
 \echo 'CGA rollback catalog preflight: no blockers; release authorization still required'
\else
 do $cga_abort$begin raise exception 'cga_rollback_blocked';end$cga_abort$;
\endif
rollback;
