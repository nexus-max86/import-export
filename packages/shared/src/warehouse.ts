import { z } from 'zod';

/** État constaté d'un article au contrôle (R-3). */
export const ITEM_CONDITIONS = ['ok', 'damaged', 'incomplete'] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];
export const ITEM_CONDITION_LABELS: Record<ItemCondition, string> = {
  ok: 'Conforme',
  damaged: 'Endommagé',
  incomplete: 'Incomplet',
};

export const WarehouseSchema = z.object({
  name: z.string().trim().min(1, 'Indiquez un nom.').max(80),
  city: z.string().trim().max(80).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
});
export type WarehouseInput = z.infer<typeof WarehouseSchema>;

export const UpdateWarehouseSchema = WarehouseSchema.partial().extend({
  isActive: z.boolean().optional(),
});
export type UpdateWarehouseInput = z.infer<typeof UpdateWarehouseSchema>;

export interface WarehouseInfo {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  isActive: boolean;
  /** Unités contrôlées et encore présentes (reçues, pas en colis) dont le dernier contrôle est ici. */
  unitsHere: number;
  createdAt: string;
}

/** Une ligne de contrôle : quantité, état, emplacement ; un motif dès que l'état n'est pas conforme. */
export const ControlLineSchema = z
  .object({
    orderItemId: z.uuid(),
    quantity: z.number().int().min(1).max(10000),
    condition: z.enum(ITEM_CONDITIONS),
    location: z.string().trim().max(60).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .refine((l) => l.condition === 'ok' || (l.note ?? '').length > 0, {
    message: 'Décrivez le problème constaté (endommagé ou incomplet).',
    path: ['note'],
  });
export type ControlLine = z.infer<typeof ControlLineSchema>;

export const ItemControlSchema = z.object({
  warehouseId: z.uuid(),
  items: z.array(ControlLineSchema).min(1).max(200),
});
export type ItemControlInput = z.infer<typeof ItemControlSchema>;

/** Onglets du stock : état des articles reçus. */
export const STOCK_TABS = ['to_control', 'available', 'damaged', 'packed', 'all'] as const;
export type StockTab = (typeof STOCK_TABS)[number];
export const STOCK_TAB_LABELS: Record<StockTab, string> = {
  to_control: 'À contrôler',
  available: 'Disponibles',
  damaged: 'Endommagés ou incomplets',
  packed: 'En colis',
  all: 'Tout le stock',
};

export const StockPageQuerySchema = z.object({
  tab: z.enum(STOCK_TABS).default('to_control'),
  warehouseId: z.uuid().optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => [25, 50, 100].includes(n), 'Taille de page : 25, 50 ou 100.')
    .default(25),
});
export type StockPageQuery = z.infer<typeof StockPageQuerySchema>;

/** Article reçu à l'entrepôt et son état (quantités en unités). */
export interface StockRow {
  /** Identifiant de l'article de commande. */
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  description: string;
  received: number;
  controlled: number;
  /** Unités endommagées ou incomplètes au contrôle. */
  damaged: number;
  packed: number;
  /** Reçues et pas encore en colis. */
  available: number;
  warehouseId: string | null;
  warehouseName: string | null;
  location: string | null;
  lastControlAt: string | null;
}

export interface StockPage {
  items: StockRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<StockTab, number>;
}

export const ReceiptPageQuerySchema = z.object({
  warehouseId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => [25, 50, 100].includes(n), 'Taille de page : 25, 50 ou 100.')
    .default(25),
});
export type ReceiptPageQuery = z.infer<typeof ReceiptPageQuerySchema>;

/** Un contrôle enregistré (journal des mouvements d'entrée). */
export interface ReceiptRow {
  id: string;
  recordedAt: string;
  warehouseName: string;
  orderId: string;
  orderNumber: string;
  description: string;
  quantity: number;
  condition: ItemCondition;
  location: string | null;
  note: string | null;
}

export interface ReceiptPage {
  items: ReceiptRow[];
  total: number;
  page: number;
  pageSize: number;
}
