-- Remise finale (audit P1-1, décision D-2) : confirmation facultative de la réception par le
-- client, dans l'application, quand la remise n'a pas été confirmée par le code (oubli du
-- livreur, retrait sans saisie). Même effet que le code : remise confirmée, une seule fois.
-- Le client ne peut confirmer que SA commande, arrivée au point de distribution (ou terminée).
-- La trace d'audit est écrite par la fonction, dans la même transaction.
-- Résultat : ok, already (remise déjà confirmée), not_ready (articles pas encore arrivés),
-- none (pas de code : commande d'un autre, client géré ou commande inconnue).
CREATE OR REPLACE FUNCTION confirm_receipt_by_customer(p_order uuid) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  DECLARE
    rec order_handover_codes%ROWTYPE;
    st "OrderStatus";
  BEGIN
    SELECT status INTO st FROM orders
     WHERE id = p_order AND customer_user_id IS NOT NULL
       AND customer_user_id = app_current_user_id();
    IF NOT FOUND THEN
      RETURN 'none';
    END IF;
    SELECT * INTO rec FROM order_handover_codes WHERE order_id = p_order FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'none';
    END IF;
    IF rec.verified_at IS NOT NULL THEN
      RETURN 'already';
    END IF;
    IF st NOT IN ('at_distribution_point', 'ready_for_handover', 'completed') THEN
      RETURN 'not_ready';
    END IF;
    UPDATE order_handover_codes
       SET verified_at = now(), verified_by = app_current_user_id(), failed_attempts = 0, locked_until = NULL
     WHERE order_id = p_order;
    INSERT INTO order_events (id, order_id, organization_id, type, actor_user_id, note)
      VALUES (gen_random_uuid(), p_order, rec.organization_id, 'handover_confirmed',
              app_current_user_id(), 'Réception confirmée par le client');
    -- Journal d'audit écrit ici : le client n'est pas membre de l'organisation (RLS d'audit_logs).
    INSERT INTO audit_logs (id, actor_user_id, actor_role, organization_id, action, entity_type, entity_id)
      VALUES (gen_random_uuid(), app_current_user_id(), 'customer', rec.organization_id,
              'order.receipt_confirmed', 'order', p_order::text);
    RETURN 'ok';
  END
  $$;
REVOKE ALL ON FUNCTION confirm_receipt_by_customer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION confirm_receipt_by_customer(uuid) TO konzia_app;
