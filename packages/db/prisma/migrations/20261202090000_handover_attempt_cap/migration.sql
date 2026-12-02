-- Code de remise (D-2), revue de sécurité : 4 chiffres = 10 000 possibilités. Avec 5 essais par
-- tranche de 15 minutes, un essai répété pendant des jours finirait par réussir. Au-delà de
-- 15 erreurs cumulées, la vérification est bloquée : la remise se confirme alors avec l'aide
-- de l'équipe Konzia. Probabilité maximale de deviner le code : 15 / 10 000.
ALTER TABLE "order_handover_codes" ADD COLUMN "total_failed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_handover_codes ADD CONSTRAINT ohc_total CHECK (total_failed >= 0);

-- Résultat : ok, already, wrong, locked, blocked (trop d'erreurs cumulées), none.
CREATE OR REPLACE FUNCTION verify_handover_code(p_order uuid, p_code text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  DECLARE
    rec order_handover_codes%ROWTYPE;
  BEGIN
    SELECT * INTO rec FROM order_handover_codes WHERE order_id = p_order FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'none';
    END IF;
    IF app_user_org_role(rec.organization_id) IS NULL
       OR app_user_org_role(rec.organization_id) NOT IN ('owner', 'logistics', 'courier') THEN
      RAISE EXCEPTION 'remise réservée au propriétaire, à la logistique et aux livreurs';
    END IF;
    IF rec.verified_at IS NOT NULL THEN
      RETURN 'already';
    END IF;
    IF rec.total_failed >= 15 THEN
      RETURN 'blocked';
    END IF;
    IF rec.locked_until IS NOT NULL AND rec.locked_until > now() THEN
      RETURN 'locked';
    END IF;
    IF p_code IS NOT NULL AND p_code = rec.code THEN
      UPDATE order_handover_codes
         SET verified_at = now(), verified_by = app_current_user_id(), failed_attempts = 0, locked_until = NULL
       WHERE order_id = p_order;
      INSERT INTO order_events (id, order_id, organization_id, type, actor_user_id, note)
        VALUES (gen_random_uuid(), p_order, rec.organization_id, 'handover_confirmed',
                app_current_user_id(), 'Code de remise vérifié');
      RETURN 'ok';
    END IF;
    UPDATE order_handover_codes
       SET total_failed = rec.total_failed + 1,
           failed_attempts = CASE WHEN rec.failed_attempts + 1 >= 5 THEN 0 ELSE rec.failed_attempts + 1 END,
           locked_until = CASE WHEN rec.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
     WHERE order_id = p_order;
    RETURN CASE
      WHEN rec.total_failed + 1 >= 15 THEN 'blocked'
      WHEN rec.failed_attempts + 1 >= 5 THEN 'locked'
      ELSE 'wrong' END;
  END
  $$;
REVOKE ALL ON FUNCTION verify_handover_code(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION verify_handover_code(uuid, text) TO konzia_app;
