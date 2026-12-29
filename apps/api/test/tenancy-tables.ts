/**
 * Toutes les tables métier soumises à la RLS, avec la colonne qui les rattache à une organisation.
 * RÈGLE : chaque nouvelle table métier est ajoutée ici ; le test inter-tenant la couvre alors.
 */
export const TENANT_TABLES: { table: string; orgColumn: string }[] = [
  { table: 'organizations', orgColumn: 'id' },
  { table: 'organization_members', orgColumn: 'organization_id' },
  { table: 'invitations', orgColumn: 'organization_id' },
  { table: 'audit_logs', orgColumn: 'organization_id' },
  { table: 'organization_service_zones', orgColumn: 'organization_id' },
  { table: 'org_customers', orgColumn: 'organization_id' },
  { table: 'files', orgColumn: 'organization_id' },
  { table: 'organization_verifications', orgColumn: 'organization_id' },
  { table: 'verification_documents', orgColumn: 'organization_id' },
  { table: 'customer_imports', orgColumn: 'organization_id' },
  { table: 'quote_request_recipients', orgColumn: 'organization_id' },
  { table: 'quotes', orgColumn: 'organization_id' },
  { table: 'quote_versions', orgColumn: 'organization_id' },
  { table: 'quote_lines', orgColumn: 'organization_id' },
  { table: 'orders', orgColumn: 'organization_id' },
  { table: 'order_items', orgColumn: 'organization_id' },
  { table: 'order_events', orgColumn: 'organization_id' },
  { table: 'order_adjustments', orgColumn: 'organization_id' },
  { table: 'payments', orgColumn: 'organization_id' },
  { table: 'payment_events', orgColumn: 'organization_id' },
  { table: 'supplier_orders', orgColumn: 'organization_id' },
  { table: 'supplier_order_items', orgColumn: 'organization_id' },
  { table: 'parcels', orgColumn: 'organization_id' },
  { table: 'parcel_items', orgColumn: 'organization_id' },
  { table: 'route_templates', orgColumn: 'organization_id' },
  { table: 'route_template_steps', orgColumn: 'organization_id' },
  { table: 'parcel_events', orgColumn: 'organization_id' },
  { table: 'shipments', orgColumn: 'organization_id' },
  { table: 'shipment_parcels', orgColumn: 'organization_id' },
  { table: 'shipment_events', orgColumn: 'organization_id' },
  { table: 'disputes', orgColumn: 'organization_id' },
  { table: 'dispute_messages', orgColumn: 'organization_id' },
  { table: 'warehouses', orgColumn: 'organization_id' },
  { table: 'item_receipts', orgColumn: 'organization_id' },
  { table: 'organization_rates', orgColumn: 'organization_id' },
  { table: 'reviews', orgColumn: 'organization_id' },
  { table: 'order_tracking_links', orgColumn: 'organization_id' },
];

/**
 * Tables rattachées à une organisation mais lisibles par le seul client de la commande : le
 * commissionnaire n'y a pas accès (code de remise, D-2). Couvertes par test/handover.test.ts.
 */
export const CUSTOMER_ONLY_TABLES: { table: string; orgColumn: string; userColumn: string }[] = [
  { table: 'order_handover_codes', orgColumn: 'organization_id', userColumn: 'customer_user_id' },
  // Signalements (R-11) : l'organisation signalée ne voit pas qui l'a signalée (test/reviews.test.ts).
  { table: 'reports', orgColumn: 'organization_id', userColumn: 'reporter_user_id' },
];

/** Données personnelles d'un utilisateur : seul leur propriétaire y accède. */
export const USER_TABLES: { table: string; userColumn: string }[] = [
  { table: 'customer_profiles', userColumn: 'user_id' },
  { table: 'addresses', userColumn: 'user_id' },
];

/** Tables jamais accessibles au rôle applicatif (chemins système uniquement). */
export const SYSTEM_ONLY_TABLES = [
  'sessions',
  'email_tokens',
  'consents',
  'outbound_messages',
  '_prisma_migrations',
];
