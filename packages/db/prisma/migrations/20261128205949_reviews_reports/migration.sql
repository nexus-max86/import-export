-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "customer_user_id" UUID NOT NULL,
    "author_name" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "status" TEXT NOT NULL DEFAULT 'published',
    "hidden_reason" TEXT,
    "hidden_at" TIMESTAMPTZ(3),
    "hidden_by" UUID,
    "reply" TEXT,
    "replied_at" TIMESTAMPTZ(3),
    "replied_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolution" TEXT,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reviews_order_id_key" ON "reviews"("order_id");

-- CreateIndex
CREATE INDEX "reviews_organization_id_created_at_idx" ON "reviews"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "reports_status_created_at_idx" ON "reports"("status", "created_at");

-- CreateIndex
CREATE INDEX "reports_organization_id_idx" ON "reports"("organization_id");

-- Avis (P1-4) ---------------------------------------------------------------------------------
ALTER TABLE reviews
  ADD CONSTRAINT reviews_rating CHECK (rating BETWEEN 1 AND 5),
  ADD CONSTRAINT reviews_comment CHECK (comment IS NULL OR length(comment) <= 1000),
  ADD CONSTRAINT reviews_author CHECK (length(trim(author_name)) BETWEEN 1 AND 60),
  ADD CONSTRAINT reviews_status CHECK (status IN ('published', 'hidden')),
  ADD CONSTRAINT reviews_hidden CHECK (status = 'published' OR length(trim(coalesce(hidden_reason, ''))) > 0),
  ADD CONSTRAINT reviews_reply CHECK (reply IS NULL OR length(trim(reply)) BETWEEN 1 AND 1000),
  ADD CONSTRAINT reviews_order_fkey FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;

-- Un avis porte sur une commande terminée du client, chez ce commissionnaire.
CREATE OR REPLACE FUNCTION reviews_check_order() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = NEW.order_id
                   AND o.customer_user_id = NEW.customer_user_id
                   AND o.organization_id = NEW.organization_id
                   AND o.status = 'completed') THEN
      RAISE EXCEPTION 'avis possible seulement sur une commande terminée du client';
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE ALL ON FUNCTION reviews_check_order() FROM PUBLIC;
CREATE TRIGGER reviews_check_order BEFORE INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION reviews_check_order();

-- Après écriture, seuls changent : la réponse du commissionnaire (une seule fois) et la modération.
CREATE OR REPLACE FUNCTION reviews_guard() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.organization_id <> OLD.organization_id OR NEW.order_id <> OLD.order_id
       OR NEW.customer_user_id <> OLD.customer_user_id OR NEW.author_name <> OLD.author_name
       OR NEW.rating <> OLD.rating OR NEW.comment IS DISTINCT FROM OLD.comment
       OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'un avis publié ne se modifie pas';
    END IF;
    IF OLD.reply IS NOT NULL AND NEW.reply IS DISTINCT FROM OLD.reply THEN
      RAISE EXCEPTION 'la réponse à un avis ne se modifie pas';
    END IF;
    RETURN NEW;
  END
  $$;
CREATE TRIGGER reviews_guard BEFORE UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION reviews_guard();
CREATE TRIGGER reviews_no_delete BEFORE DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- RLS : avis publiés d'un commissionnaire approuvé lisibles par tous ; l'auteur et
-- l'organisation voient aussi un avis masqué. Le client écrit ; le propriétaire ou un
-- commercial répond. La modération passe par le chemin système (administration).
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON reviews TO konzia_app;
GRANT UPDATE (reply, replied_at, replied_by) ON reviews TO konzia_app;
CREATE POLICY reviews_select ON reviews FOR SELECT TO konzia_app
  USING ((status = 'published'
          AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = organization_id AND o.status = 'approved'))
         OR customer_user_id = app_current_user_id()
         OR organization_id IN (SELECT app_user_org_ids()));
CREATE POLICY reviews_insert ON reviews FOR INSERT TO konzia_app
  WITH CHECK (customer_user_id = app_current_user_id() AND status = 'published'
              AND reply IS NULL AND hidden_at IS NULL);
CREATE POLICY reviews_update ON reviews FOR UPDATE TO konzia_app
  USING (app_user_org_role(organization_id) IN ('owner', 'sales'))
  WITH CHECK (app_user_org_role(organization_id) IN ('owner', 'sales') AND replied_by = app_current_user_id());

-- Signalements (R-11) -------------------------------------------------------------------------
ALTER TABLE reports
  ADD CONSTRAINT reports_target CHECK (target_type IN ('organization', 'review')),
  ADD CONSTRAINT reports_category CHECK (category IN ('fraud', 'no_delivery', 'abusive', 'fake_review', 'inappropriate', 'other')),
  ADD CONSTRAINT reports_details CHECK (length(trim(details)) BETWEEN 10 AND 1000),
  ADD CONSTRAINT reports_status CHECK (status IN ('open', 'resolved', 'dismissed')),
  ADD CONSTRAINT reports_resolution CHECK (status = 'open' OR length(trim(coalesce(resolution, ''))) > 0);
-- Un seul signalement ouvert par personne et par cible.
CREATE UNIQUE INDEX reports_one_open ON reports (reporter_user_id, target_type, target_id) WHERE status = 'open';

-- La cible existe et l'organisation concernée est la bonne (jamais choisie librement).
CREATE OR REPLACE FUNCTION reports_check_target() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
  BEGIN
    IF NEW.target_type = 'organization' THEN
      IF NEW.target_id <> NEW.organization_id
         OR NOT EXISTS (SELECT 1 FROM organizations WHERE id = NEW.target_id) THEN
        RAISE EXCEPTION 'commissionnaire signalé introuvable';
      END IF;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM reviews WHERE id = NEW.target_id AND organization_id = NEW.organization_id) THEN
        RAISE EXCEPTION 'avis signalé introuvable';
      END IF;
    END IF;
    RETURN NEW;
  END
  $$;
REVOKE ALL ON FUNCTION reports_check_target() FROM PUBLIC;
CREATE TRIGGER reports_check_target BEFORE INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION reports_check_target();
CREATE TRIGGER reports_no_delete BEFORE DELETE ON reports FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- RLS : l'auteur seul lit et écrit ses signalements (l'organisation signalée ne voit pas qui
-- l'a signalée) ; le traitement passe par le chemin système (administration).
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON reports TO konzia_app;
CREATE POLICY reports_select ON reports FOR SELECT TO konzia_app
  USING (reporter_user_id = app_current_user_id());
CREATE POLICY reports_insert ON reports FOR INSERT TO konzia_app
  WITH CHECK (reporter_user_id = app_current_user_id() AND status = 'open');
