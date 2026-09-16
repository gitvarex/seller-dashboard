/**
 * Attachment vocabulary and formatting, free of Node imports so client
 * components can use them. The storage side lives in `attachments.ts`, which
 * touches the filesystem and must stay server-only.
 */

export const ATTACHMENT_KINDS = [
  'PURCHASE_RECEIPT',
  'SALE_INVOICE',
  'SHIPPING_LABEL',
  'OTHER',
] as const;

export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  PURCHASE_RECEIPT: 'Purchase receipt',
  SALE_INVOICE: 'Sale invoice',
  SHIPPING_LABEL: 'Shipping label',
  OTHER: 'Other document',
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
