-- CreateTable
CREATE TABLE "order_tracking_links" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(3),
    "revoked_by" UUID,
    "last_viewed_at" TIMESTAMPTZ(3),

    CONSTRAINT "order_tracking_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_tracking_links_token_key" ON "order_tracking_links"("token");

-- CreateIndex
CREATE INDEX "order_tracking_links_organization_id_idx" ON "order_tracking_links"("organization_id");

-- CreateIndex
CREATE INDEX "order_tracking_links_order_id_idx" ON "order_tracking_links"("order_id");

-- AddForeignKey
ALTER TABLE "order_tracking_links" ADD CONSTRAINT "otl_order_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- Lien de suivi sans compte (retour terrain R1, audit P1-5) ------------------------------------
-- Le jeton est gardé en clair : il ne donne à lire qu'une partie de ce que voit déjà quiconque
-- lit cette table (articles et étapes de la commande), et le commissionnaire doit pouvoir le
-- renvoyer. Il n'ouvre aucune session et ne permet aucune action.
ALTER TABLE order_tracking_links
  ADD CONSTRAINT otl_token CHECK (token ~ '^[A-Za-z0-9_-]{32}$'),
  ADD CONSTRAINT otl_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL));
-- Un seul lien actif par commande.
CREATE UNIQUE INDEX order_tracking_links_one_active ON order_tracking_links (order_id) WHERE revoked_at IS NULL;
CREATE TRIGGER otl_no_delete BEFORE DELETE ON order_tracking_links FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- RLS : lu par les membres de l'organisation ; créé et désactivé par ceux qui suivent la
-- commande (propriétaire, commercial, acheteur, logistique), jamais réactivé.
ALTER TABLE order_tracking_links ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON order_tracking_links TO konzia_app;
GRANT UPDATE (revoked_at, revoked_by) ON order_tracking_links TO konzia_app;
CREATE POLICY otl_select ON order_tracking_links FOR SELECT TO konzia_app
  USING (organization_id IN (SELECT app_user_org_ids()));
CREATE POLICY otl_insert ON order_tracking_links FOR INSERT TO konzia_app
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'sales', 'buyer', 'logistics')
              AND created_by = app_current_user_id()
              AND revoked_at IS NULL AND last_viewed_at IS NULL
              AND EXISTS (SELECT 1 FROM orders o
                           WHERE o.id = order_id AND o.organization_id = order_tracking_links.organization_id));
CREATE POLICY otl_update ON order_tracking_links FOR UPDATE TO konzia_app
  USING (app_user_org_role(organization_id) IN ('owner', 'sales', 'buyer', 'logistics') AND revoked_at IS NULL)
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'sales', 'buyer', 'logistics')
              AND revoked_by = app_current_user_id());

-- Lecture publique par le jeton : le seul chemin vers ces données sans session. Ne renvoie que
-- le numéro, l'étape, les articles (sans prix), l'historique des statuts (sans notes) et les
-- étapes des colis visibles du client ; jamais de montant, de note interne ni de coordonnées du
-- client. NULL si le lien est inconnu ou désactivé, la commande annulée, ou terminée depuis plus
-- de 30 jours.
CREATE OR REPLACE FUNCTION public_order_tracking(p_token text) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  DECLARE
    l order_tracking_links%ROWTYPE;
    o orders%ROWTYPE;
    done_at timestamptz;
  BEGIN
    IF p_token IS NULL OR p_token !~ '^[A-Za-z0-9_-]{32}$' THEN
      RETURN NULL;
    END IF;
    SELECT * INTO l FROM order_tracking_links WHERE token = p_token AND revoked_at IS NULL;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    SELECT * INTO o FROM orders WHERE id = l.order_id;
    IF o.status = 'cancelled' THEN
      RETURN NULL;
    END IF;
    IF o.status = 'completed' THEN
      SELECT max(at) INTO done_at FROM order_events WHERE order_id = o.id AND to_status = 'completed';
      IF done_at IS NOT NULL AND done_at < now() - interval '30 days' THEN
        RETURN NULL;
      END IF;
    END IF;
    IF l.last_viewed_at IS NULL OR l.last_viewed_at < now() - interval '1 hour' THEN
      UPDATE order_tracking_links SET last_viewed_at = now() WHERE id = l.id;
    END IF;
    RETURN jsonb_build_object(
      'orderNumber', o.number,
      'status', o.status,
      'createdAt', o.created_at,
      'organizationName', (SELECT name FROM organizations WHERE id = o.organization_id),
      'organizationWhatsapp', (SELECT phone_whatsapp FROM organizations WHERE id = o.organization_id),
      'handoverConfirmedAt', (SELECT verified_at FROM order_handover_codes WHERE order_id = o.id),
      'items', coalesce((
        SELECT jsonb_agg(jsonb_build_object('description', oi.description, 'quantity', oi.quantity)
                         ORDER BY oi.created_at, oi.id)
          FROM order_items oi WHERE oi.order_id = o.id), '[]'::jsonb),
      'statusHistory', coalesce((
        SELECT jsonb_agg(jsonb_build_object('status', e.to_status, 'at', e.at) ORDER BY e.at, e.id)
          FROM order_events e WHERE e.order_id = o.id AND e.to_status IS NOT NULL), '[]'::jsonb),
      'parcels', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
                 'parcelCode', p.code,
                 'status', p.status,
                 'items', (SELECT jsonb_agg(jsonb_build_object('description', oi.description, 'quantity', pi.quantity)
                                            ORDER BY oi.created_at, oi.id)
                             FROM parcel_items pi JOIN order_items oi ON oi.id = pi.order_item_id
                            WHERE pi.parcel_id = p.id AND pi.removed_at IS NULL AND oi.order_id = o.id),
                 'events', coalesce((
                   SELECT jsonb_agg(jsonb_build_object(
                            'kind', e.kind, 'anomalyType', e.anomaly_type,
                            'label', coalesce(s.label_fr, e.step_code),
                            'occurredAt', e.occurred_at, 'location', e.location)
                          ORDER BY e.occurred_at, e.id)
                     FROM parcel_events e
                     LEFT JOIN route_template_steps s
                            ON s.route_template_id = coalesce(p.route_template_id, '00000000-0000-7000-8000-000000000001')
                           AND s.code = e.step_code
                    WHERE e.parcel_id = p.id AND e.visible_to_customer), '[]'::jsonb))
               ORDER BY p.code)
          FROM parcels p
         WHERE p.status <> 'cancelled'
           AND EXISTS (SELECT 1 FROM parcel_items pi JOIN order_items oi ON oi.id = pi.order_item_id
                        WHERE pi.parcel_id = p.id AND pi.removed_at IS NULL AND oi.order_id = o.id)), '[]'::jsonb)
    );
  END
  $$;
REVOKE ALL ON FUNCTION public_order_tracking(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_order_tracking(text) TO konzia_app;
