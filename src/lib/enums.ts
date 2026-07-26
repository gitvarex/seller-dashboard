/**
 * SQLite has no enum type, so these string unions are the source of truth for
 * every status/kind column in the schema. Keep the `*_VALUES` arrays in sync
 * with the unions — zod schemas are built from the arrays.
 */

export const ITEM_STATUS_VALUES = [
  'DRAFT',
  'READY',
  'ACTIVE',
  'SOLD',
  'ARCHIVED',
] as const;
export type ItemStatus = (typeof ITEM_STATUS_VALUES)[number];

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  DRAFT: 'Draft',
  READY: 'Ready to list',
  ACTIVE: 'Listed',
  SOLD: 'Sold',
  ARCHIVED: 'Archived',
};

export const CONDITION_VALUES = [
  'NEW',
  'NEW_OTHER',
  'NEW_WITH_DEFECTS',
  'REFURBISHED',
  'USED_EXCELLENT',
  'USED_GOOD',
  'USED_FAIR',
  'FOR_PARTS',
] as const;
export type Condition = (typeof CONDITION_VALUES)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  NEW: 'New',
  NEW_OTHER: 'New (other)',
  NEW_WITH_DEFECTS: 'New with defects',
  REFURBISHED: 'Refurbished',
  USED_EXCELLENT: 'Used — excellent',
  USED_GOOD: 'Used — good',
  USED_FAIR: 'Used — fair',
  FOR_PARTS: 'For parts / not working',
};

export const MARKETPLACE_VALUES = ['EBAY', 'MERCARI', 'FACEBOOK', 'POSHMARK', 'DEPOP'] as const;
export type Marketplace = (typeof MARKETPLACE_VALUES)[number];

export const MARKETPLACE_LABELS: Record<Marketplace, string> = {
  EBAY: 'eBay',
  MERCARI: 'Mercari',
  FACEBOOK: 'Facebook Marketplace',
  POSHMARK: 'Poshmark',
  DEPOP: 'Depop',
};

export const LISTING_STATUS_VALUES = [
  'DRAFT',
  'QUEUED',
  'PUBLISHING',
  'ACTIVE',
  'SOLD',
  'ENDED',
  'ERROR',
] as const;
export type ListingStatus = (typeof LISTING_STATUS_VALUES)[number];

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  DRAFT: 'Draft',
  QUEUED: 'Queued',
  PUBLISHING: 'Publishing',
  ACTIVE: 'Live',
  SOLD: 'Sold',
  ENDED: 'Ended',
  ERROR: 'Error',
};

export const TRANSACTION_TYPE_VALUES = [
  'SALE',
  'SHIPPING_INCOME',
  'PURCHASE',
  'FEE',
  'SHIPPING_COST',
  'REFUND',
  'EXPENSE',
  'PAYOUT',
  'ADJUSTMENT',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPE_VALUES)[number];

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  SALE: 'Sale',
  SHIPPING_INCOME: 'Shipping collected',
  PURCHASE: 'Inventory purchase',
  FEE: 'Marketplace fee',
  SHIPPING_COST: 'Shipping cost',
  REFUND: 'Refund',
  EXPENSE: 'Expense',
  PAYOUT: 'Payout',
  ADJUSTMENT: 'Adjustment',
};

/** Transaction types that represent money leaving the business. */
export const OUTFLOW_TYPES: readonly TransactionType[] = [
  'PURCHASE',
  'FEE',
  'SHIPPING_COST',
  'REFUND',
  'EXPENSE',
];

export const CONNECTION_STATUS_VALUES = [
  'DISCONNECTED',
  'CONNECTED',
  'EXPIRED',
  'ERROR',
] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUS_VALUES)[number];
