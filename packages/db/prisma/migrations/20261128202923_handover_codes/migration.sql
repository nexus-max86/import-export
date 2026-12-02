-- CreateTable
CREATE TABLE "order_handover_codes" (
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "customer_user_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "verified_at" TIMESTAMPTZ(3),
    "verified_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_handover_codes_pkey" PRIMARY KEY ("order_id")
);

-- CreateIndex
CREATE INDEX "order_handover_codes_organization_id_idx" ON "order_handover_codes"("organization_id");

-- Code de remise (D-2) ------------------------------------------------------------------------
ALTER TABLE order_handover_codes
  ADD CONSTRAINT ohc_code CHECK (code ~ '^[0-9]{4}$'),
  ADD CONSTRAINT ohc_attempts CHECK (failed_attempts >= 0),
  ADD CONSTRAINT ohc_order_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
CREATE TRIGGER ohc_no_delete BEFORE DELETE ON order_handover_codes FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- 4 chiffres tirés du générateur sûr de PostgreSQL (gen_random_uuid), sans extension.
CREATE OR REPLACE FUNCTION handover_new_code() RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 10000)::text, 4, '0')
$$;

-- Un code par commande d'un client qui a un compte (un client géré n'a pas d'application).
-- Si la fiche est réclamée plus tard (compte créé), le code suit le nouveau client.
CREATE OR REPLACE FUNCTION orders_handover_code() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  BEGIN
    IF NEW.customer_user_id IS NOT NULL THEN
      INSERT INTO order_handover_codes (order_id, organization_id, customer_user_id, code)
        VALUES (NEW.id, NEW.organization_id, NEW.customer_user_id, handover_new_code())
        ON CONFLICT (order_id) DO UPDATE SET customer_user_id = EXCLUDED.customer_user_id
          WHERE order_handover_codes.verified_at IS NULL;
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE ALL ON FUNCTION orders_handover_code() FROM PUBLIC;
CREATE TRIGGER orders_handover_code AFTER INSERT OR UPDATE OF customer_user_id ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_handover_code();

-- Commandes existantes.
INSERT INTO order_handover_codes (order_id, organization_id, customer_user_id, code)
  SELECT id, organization_id, customer_user_id, handover_new_code() FROM orders
   WHERE customer_user_id IS NOT NULL
  ON CONFLICT (order_id) DO NOTHING;

-- Vérification à la remise, par un membre autorisé (propriétaire, logistique, livreur) :
-- le commissionnaire ne lit jamais le code. 5 erreurs bloquent 15 minutes.
-- Résultat : ok, already (déjà vérifié), wrong, locked, none (pas de code : client géré).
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
       SET failed_attempts = CASE WHEN rec.failed_attempts + 1 >= 5 THEN 0 ELSE rec.failed_attempts + 1 END,
           locked_until = CASE WHEN rec.failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
     WHERE order_id = p_order;
    RETURN CASE WHEN rec.failed_attempts + 1 >= 5 THEN 'locked' ELSE 'wrong' END;
  END
  $$;
REVOKE ALL ON FUNCTION verify_handover_code(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION verify_handover_code(uuid, text) TO konzia_app;

-- RLS : seul le client de la commande lit son code ; aucune écriture directe par l'application.
ALTER TABLE order_handover_codes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON order_handover_codes TO konzia_app;
CREATE POLICY ohc_select ON order_handover_codes FOR SELECT TO konzia_app
  USING (customer_user_id = app_current_user_id());
