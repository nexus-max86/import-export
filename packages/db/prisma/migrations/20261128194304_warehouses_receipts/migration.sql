-- CreateTable
CREATE TABLE "warehouses" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "address" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_receipts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "supplier_order_id" UUID,
    "quantity" INTEGER NOT NULL,
    "condition" TEXT NOT NULL,
    "location" TEXT,
    "note" TEXT,
    "recorded_by" UUID NOT NULL,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "warehouses_organization_id_idx" ON "warehouses"("organization_id");

-- CreateIndex
CREATE INDEX "item_receipts_organization_id_recorded_at_idx" ON "item_receipts"("organization_id", "recorded_at");

-- CreateIndex
CREATE INDEX "item_receipts_order_item_id_idx" ON "item_receipts"("order_item_id");

-- CreateIndex
CREATE INDEX "item_receipts_warehouse_id_idx" ON "item_receipts"("warehouse_id");

-- AddForeignKey
ALTER TABLE "item_receipts" ADD CONSTRAINT "item_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_receipts" ADD CONSTRAINT "item_receipts_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Règles métier (R-3) -------------------------------------------------------------------------
ALTER TABLE warehouses
  ADD CONSTRAINT warehouses_name CHECK (length(trim(name)) BETWEEN 1 AND 80);
-- Un nom d'entrepôt unique par organisation (sans tenir compte de la casse).
CREATE UNIQUE INDEX warehouses_org_name ON warehouses (organization_id, lower(trim(name)));
-- Un entrepôt ne se supprime pas : il se désactive (les contrôles passés y restent rattachés).
CREATE TRIGGER warehouses_no_delete BEFORE DELETE ON warehouses FOR EACH ROW EXECUTE FUNCTION forbid_delete();

ALTER TABLE item_receipts
  ADD CONSTRAINT item_receipts_qty CHECK (quantity > 0 AND quantity <= 10000),
  ADD CONSTRAINT item_receipts_condition CHECK (condition IN ('ok', 'damaged', 'incomplete')),
  ADD CONSTRAINT item_receipts_location CHECK (location IS NULL OR length(location) <= 60),
  ADD CONSTRAINT item_receipts_note CHECK (note IS NULL OR length(note) <= 500),
  -- Un article endommagé ou incomplet porte toujours une explication.
  ADD CONSTRAINT item_receipts_note_required CHECK (condition = 'ok' OR length(trim(coalesce(note, ''))) > 0);

-- Cohérence : entrepôt actif et article de la même organisation ; jamais plus contrôlé que reçu.
-- SECURITY DEFINER : lit l'article et les contrôles sans repasser par la RLS (la logistique ne
-- modifie pas les articles) ; le verrou consultatif sérialise les contrôles d'un même article.
CREATE OR REPLACE FUNCTION item_receipts_check() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  DECLARE
    received int;
    controlled int;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.order_item_id::text, 1));
    IF NOT EXISTS (SELECT 1 FROM warehouses w WHERE w.id = NEW.warehouse_id
                   AND w.organization_id = NEW.organization_id AND w.is_active) THEN
      RAISE EXCEPTION 'entrepôt inconnu ou désactivé';
    END IF;
    SELECT qty_received INTO received FROM order_items
      WHERE id = NEW.order_item_id AND organization_id = NEW.organization_id;
    IF received IS NULL THEN
      RAISE EXCEPTION 'article inconnu pour cette organisation';
    END IF;
    SELECT coalesce(sum(quantity), 0) INTO controlled FROM item_receipts
      WHERE order_item_id = NEW.order_item_id;
    IF controlled + NEW.quantity > received THEN
      RAISE EXCEPTION 'quantité contrôlée supérieure aux articles reçus';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE ALL ON FUNCTION item_receipts_check() FROM PUBLIC;
CREATE TRIGGER item_receipts_check BEFORE INSERT ON item_receipts
  FOR EACH ROW EXECUTE FUNCTION item_receipts_check();
CREATE TRIGGER item_receipts_no_delete BEFORE DELETE ON item_receipts FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER item_receipts_immutable BEFORE UPDATE ON item_receipts FOR EACH ROW EXECUTE FUNCTION forbid_update();

-- RLS : lecture par les membres de l'organisation (aucun coût dans ces tables) ;
-- entrepôts gérés par le propriétaire et la logistique ; contrôles saisis par le propriétaire,
-- l'acheteur (à la réception) et la logistique.
ALTER TABLE warehouses ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON warehouses TO konzia_app;
GRANT UPDATE (name, city, address, is_active, updated_at) ON warehouses TO konzia_app;
CREATE POLICY warehouses_select ON warehouses FOR SELECT TO konzia_app
  USING (organization_id IN (SELECT app_user_org_ids()));
CREATE POLICY warehouses_insert ON warehouses FOR INSERT TO konzia_app
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'logistics')
              AND created_by = app_current_user_id());
CREATE POLICY warehouses_update ON warehouses FOR UPDATE TO konzia_app
  USING (app_user_org_role(organization_id) IN ('owner', 'logistics'))
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'logistics'));

ALTER TABLE item_receipts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON item_receipts TO konzia_app;
CREATE POLICY item_receipts_select ON item_receipts FOR SELECT TO konzia_app
  USING (organization_id IN (SELECT app_user_org_ids()));
CREATE POLICY item_receipts_insert ON item_receipts FOR INSERT TO konzia_app
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'buyer', 'logistics')
              AND recorded_by = app_current_user_id());
