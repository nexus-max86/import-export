import { z } from 'zod';
import { MARKETPLACE_CODES, type MarketplaceCode } from './organizations';

export const SUPPLIER_CURRENCIES = ['USD', 'CNY', 'CDF'] as const;

export const SupplierOrderSchema = z.object({
  marketplace: z
    .enum(MARKETPLACE_CODES as [MarketplaceCode, ...MarketplaceCode[]])
    .nullable()
    .optional(),
  storeName: z.string().trim().min(1, 'Indiquez la boutique ou le vendeur.').max(200),
  externalRef: z.string().trim().max(100).nullable().optional(),
  purchasedAt: z.iso.datetime(),
  amount: z.number().int().positive('Montant payé au vendeur, en centimes.').max(10_000_000_000),
  currency: z.enum(SUPPLIER_CURRENCIES),
  conversionFeeAmount: z.number().int().min(0).max(1_000_000_000).default(0),
  sellerTrackingNumber: z.string().trim().max(100).nullable().optional(),
  proofFileId: z.uuid().nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  items: z
    .array(z.object({ orderItemId: z.uuid(), quantity: z.number().int().min(1).max(10000) }))
    .min(1, 'Choisissez au moins un article.')
    .max(200),
});
export type SupplierOrderInput = z.infer<typeof SupplierOrderSchema>;

export const ReceiveSchema = z.object({
  items: z
    .array(
      z.object({
        orderItemId: z.uuid(),
        qtyReceived: z.number().int().min(0).max(10000),
        /** Contrôle à la réception (R-3), pris en compte seulement avec `warehouseId`. */
        condition: z.enum(['ok', 'damaged', 'incomplete']).optional(),
        location: z.string().trim().max(60).nullable().optional(),
        note: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1),
  /** Entrepôt de réception : les unités nouvellement reçues y sont enregistrées comme contrôlées. */
  warehouseId: z.uuid().optional(),
});
export type ReceiveInput = z.infer<typeof ReceiveSchema>;

export const UpdateSupplierOrderSchema = z.object({
  sellerTrackingNumber: z.string().trim().max(100).nullable().optional(),
  status: z.literal('shipped_by_seller').optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});

export type SupplierOrderStatus =
  | 'placed'
  | 'shipped_by_seller'
  | 'partially_received'
  | 'received'
  | 'refunded'
  | 'cancelled';

export const SUPPLIER_STATUS_LABELS: Record<SupplierOrderStatus, string> = {
  placed: 'Commandé chez le vendeur',
  shipped_by_seller: 'Expédié par le vendeur',
  partially_received: 'Reçu en partie',
  received: 'Reçu',
  refunded: 'Remboursé par le vendeur',
  cancelled: 'Annulé',
};

export interface SupplierOrderInfo {
  id: string;
  marketplace: MarketplaceCode | null;
  storeName: string;
  externalRef: string | null;
  purchasedAt: string;
  amount: number;
  currency: string;
  conversionFeeAmount: number;
  sellerTrackingNumber: string | null;
  hasProof: boolean;
  note: string | null;
  status: SupplierOrderStatus;
  items: {
    orderItemId: string;
    orderId: string;
    orderNumber: string;
    description: string;
    qtyPurchased: number;
    qtyReceived: number;
  }[];
}

/** Article de commande encore à acheter (pour composer un achat groupé). */
export interface PurchasableItem {
  orderItemId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  description: string;
  quantity: number;
  qtyPurchased: number;
  canPurchase: boolean;
  blockedReason: string | null;
}

/** Liste paginée des achats chez les vendeurs (espace professionnel). */
export const ORG_PURCHASE_TABS = ['progress', 'received', 'closed', 'all'] as const;
export type OrgPurchaseTab = (typeof ORG_PURCHASE_TABS)[number];
export const ORG_PURCHASE_TAB_STATUSES: Record<
  Exclude<OrgPurchaseTab, 'all'>,
  SupplierOrderStatus[]
> = {
  progress: ['placed', 'shipped_by_seller', 'partially_received'],
  received: ['received'],
  closed: ['refunded', 'cancelled'],
};

export const OrgPurchasePageQuerySchema = z.object({
  tab: z.enum(ORG_PURCHASE_TABS).default('progress'),
  q: z.string().trim().max(80).optional(),
  sort: z.enum(['date', 'amount']).default('date'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => [25, 50, 100].includes(n), 'Taille de page : 25, 50 ou 100.')
    .default(25),
});
export type OrgPurchasePageQuery = z.infer<typeof OrgPurchasePageQuerySchema>;

export interface OrgPurchasePage {
  items: SupplierOrderInfo[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<OrgPurchaseTab, number>;
}
