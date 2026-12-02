-- Index des nouvelles requêtes (vue Stock par organisation, rapports sur une période, listes
-- triées par date de création).
-- CreateIndex
CREATE INDEX "order_events_organization_id_at_idx" ON "order_events"("organization_id", "at");

-- CreateIndex
CREATE INDEX "order_items_organization_id_idx" ON "order_items"("organization_id");

-- CreateIndex
CREATE INDEX "orders_organization_id_created_at_idx" ON "orders"("organization_id", "created_at");
