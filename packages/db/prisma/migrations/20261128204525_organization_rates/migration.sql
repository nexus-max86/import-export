-- CreateTable
CREATE TABLE "organization_rates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "mode" TEXT NOT NULL,
    "price_per_kg" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "lead_time_min_days" INTEGER NOT NULL,
    "lead_time_max_days" INTEGER NOT NULL,
    "note" TEXT,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organization_rates_organization_id_mode_key" ON "organization_rates"("organization_id", "mode");

-- Règles des tarifs publiés (R-10) ------------------------------------------------------------
ALTER TABLE organization_rates
  ADD CONSTRAINT rates_mode CHECK (mode IN ('air', 'sea', 'road')),
  ADD CONSTRAINT rates_currency CHECK (currency IN ('USD', 'CDF')),
  ADD CONSTRAINT rates_price CHECK (price_per_kg > 0 AND price_per_kg <= 100000000000),
  ADD CONSTRAINT rates_lead CHECK (lead_time_min_days >= 1 AND lead_time_max_days >= lead_time_min_days
                                   AND lead_time_max_days <= 365),
  ADD CONSTRAINT rates_note CHECK (note IS NULL OR length(note) <= 300);

-- RLS : publics pour un commissionnaire approuvé (comme son profil), visibles des membres ;
-- modifiés par le propriétaire seul (org.settings.edit).
ALTER TABLE organization_rates ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON organization_rates TO konzia_app;
GRANT UPDATE (price_per_kg, currency, lead_time_min_days, lead_time_max_days, note, updated_by, updated_at)
  ON organization_rates TO konzia_app;
CREATE POLICY rates_select ON organization_rates FOR SELECT TO konzia_app
  USING (organization_id IN (SELECT app_user_org_ids())
         OR EXISTS (SELECT 1 FROM organizations o WHERE o.id = organization_id AND o.status = 'approved'));
CREATE POLICY rates_insert ON organization_rates FOR INSERT TO konzia_app
  WITH CHECK (app_user_org_role(organization_id) = 'owner' AND updated_by = app_current_user_id());
CREATE POLICY rates_update ON organization_rates FOR UPDATE TO konzia_app
  USING (app_user_org_role(organization_id) = 'owner')
  WITH CHECK (app_user_org_role(organization_id) = 'owner' AND updated_by = app_current_user_id());
CREATE POLICY rates_delete ON organization_rates FOR DELETE TO konzia_app
  USING (app_user_org_role(organization_id) = 'owner');
