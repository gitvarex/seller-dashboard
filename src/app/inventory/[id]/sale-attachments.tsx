'use client';

import * as React from 'react';
import { Paperclip } from 'lucide-react';
import { Modal } from '@/components/modal';
import { AttachmentsPanel, type AttachmentRow } from '@/components/attachments-panel';
import { cn } from '@/lib/utils';

/**
 * The per-sale paperwork button on the sales table.
 *
 * A dialog rather than an inline panel: a sales table is a place to scan
 * figures, and an upload box repeated down every row would bury them.
 */
export function SaleAttachments({
  saleId,
  label,
  attachments,
}: {
  saleId: string;
  /** Names the order in the dialog, e.g. "Mercari · 14 Mar 2026". */
  label: string;
  attachments: AttachmentRow[];
}) {
  const [open, setOpen] = React.useState(false);
  const count = attachments.length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={count > 0 ? `${count} attached` : 'Attach the invoice for this order'}
        className={cn(
          'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px]',
          'transition-colors',
          count > 0
            ? 'border-line bg-sunken text-ink-secondary hover:bg-hover hover:text-ink'
            : 'border-transparent text-ink-muted hover:border-line hover:bg-hover hover:text-ink',
        )}
      >
        <Paperclip className="size-3" aria-hidden />
        {count > 0 ? count : 'Attach'}
      </button>

      {/* Mounted only while open. A sales table runs to hundreds of rows, and
          a permanent dialog per row is that many upload forms in the DOM. */}
      {open ? (
        <Modal
          open
          onClose={() => setOpen(false)}
          title="Order paperwork"
          description={label}
        >
          <AttachmentsPanel
            attachments={attachments}
            saleId={saleId}
            defaultKind="SALE_INVOICE"
            compact
          />
        </Modal>
      ) : null}
    </>
  );
}
