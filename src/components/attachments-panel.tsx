'use client';

import * as React from 'react';
import {
  FileText,
  Image as ImageIcon,
  Paperclip,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, Select, Spinner } from '@/components/ui';
import {
  ATTACHMENT_KINDS,
  ATTACHMENT_KIND_LABELS,
  formatBytes,
  type AttachmentKind,
} from '@/lib/attachment-kinds';
import { formatDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import {
  removeAttachment,
  uploadAttachment,
} from '@/app/inventory/[id]/attachment-actions';

export interface AttachmentRow {
  id: string;
  kind: string;
  filename: string;
  mimeType: string;
  bytes: number;
  notes: string | null;
  createdAt: string;
}

/**
 * Receipts and invoices for one item or one sale.
 *
 * Files open in a new tab rather than downloading, because the common action
 * is checking a figure against the paperwork, not filing it away again.
 */
export function AttachmentsPanel({
  attachments,
  itemId,
  saleId,
  defaultKind = 'PURCHASE_RECEIPT',
  compact = false,
}: {
  attachments: AttachmentRow[];
  /** Exactly one of these. */
  itemId?: string;
  saleId?: string;
  defaultKind?: AttachmentKind;
  compact?: boolean;
}) {
  const [kind, setKind] = React.useState<AttachmentKind>(defaultKind);
  const [pending, startTransition] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  function send(files: FileList | File[]) {
    const list = [...files];
    if (list.length === 0) return;
    setError(null);

    startTransition(async () => {
      for (const file of list) {
        const body = new FormData();
        body.append('file', file);
        body.append('kind', kind);
        if (itemId) body.append('itemId', itemId);
        if (saleId) body.append('saleId', saleId);

        const result = await uploadAttachment(body);
        if (!result.ok) {
          setError(result.error);
          break;
        }
      }
      if (inputRef.current) inputRef.current.value = '';
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeAttachment(id);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className={cn('space-y-3', compact ? 'p-0' : 'p-5')}>
      {attachments.length > 0 ? (
        <ul className="space-y-1.5">
          {attachments.map((a) => {
            const isPdf = a.mimeType === 'application/pdf';
            return (
              <li
                key={a.id}
                className="flex items-center gap-3 rounded-lg border border-line bg-sunken px-3 py-2"
              >
                <span className="shrink-0 text-ink-muted" aria-hidden>
                  {isPdf ? <FileText className="size-4" /> : <ImageIcon className="size-4" />}
                </span>

                <div className="min-w-0 flex-1">
                  <a
                    href={`/api/attachments/${a.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block truncate text-sm text-ink underline-offset-2 hover:underline"
                  >
                    {a.filename}
                  </a>
                  <p className="text-[11px] text-ink-muted">
                    {ATTACHMENT_KIND_LABELS[a.kind as AttachmentKind] ?? a.kind} ·{' '}
                    {formatBytes(a.bytes)} · added {formatDate(a.createdAt)}
                    {a.notes ? ` · ${a.notes}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => remove(a.id)}
                  disabled={pending}
                  aria-label={`Remove ${a.filename}`}
                  className="shrink-0 rounded-md p-1.5 text-ink-muted hover:bg-hover hover:text-critical-text disabled:opacity-50"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          send(e.dataTransfer.files);
        }}
        className={cn(
          'rounded-lg border border-dashed px-4 py-4 text-center transition-colors',
          dragging ? 'border-accent bg-accent-wash' : 'border-line-strong bg-surface',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="application/pdf,image/*"
          className="sr-only"
          onChange={(e) => e.target.files && send(e.target.files)}
        />

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as AttachmentKind)}
            aria-label="Document type"
            className="h-8 w-auto text-xs"
            disabled={pending}
          >
            {ATTACHMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {ATTACHMENT_KIND_LABELS[k]}
              </option>
            ))}
          </Select>

          <Button
            type="button"
            size="sm"
            onClick={() => inputRef.current?.click()}
            disabled={pending}
          >
            {pending ? <Spinner className="size-3.5" /> : <Upload className="size-3.5" />}
            Attach file
          </Button>
        </div>

        <p className="mt-2 text-[11px] text-ink-muted">
          Drop a PDF or a photo here. Stored on this machine, never uploaded anywhere.
        </p>
      </div>

      {error ? (
        <p role="alert" className="text-xs text-critical-text">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The paperclip and count shown against a sale row. */
export function AttachmentCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Badge tone="neutral">
      <Paperclip className="size-3" aria-hidden />
      {count}
    </Badge>
  );
}
