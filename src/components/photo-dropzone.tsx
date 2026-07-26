'use client';

import { useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { ImagePlus, Loader2, Star, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface UploadedPhoto {
  url: string;
  filename: string;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
}

export function PhotoDropzone({
  photos,
  onChange,
  onError,
  max = 12,
}: {
  photos: UploadedPhoto[];
  onChange: (photos: UploadedPhoto[]) => void;
  onError?: (message: string | null) => void;
  max?: number;
}) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const upload = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const room = max - photos.length;
      if (room <= 0) {
        onError?.(`You can attach ${max} photos to one item.`);
        return;
      }

      setUploading(true);
      onError?.(null);

      try {
        const body = new FormData();
        for (const file of list.slice(0, room)) body.append('files', file);

        const res = await fetch('/api/uploads', { method: 'POST', body });
        const json = await res.json();

        if (!res.ok) {
          onError?.(json.error ?? 'Upload failed.');
          return;
        }

        onChange([...photos, ...(json.photos as UploadedPhoto[])]);

        // Partial failures still report — the good photos are already in.
        if (Array.isArray(json.errors) && json.errors.length > 0) {
          onError?.(json.errors.join(' '));
        }
        if (list.length > room) {
          onError?.(`Only the first ${room} photos were added — the limit is ${max}.`);
        }
      } catch {
        onError?.('Upload failed. Is the dev server still running?');
      } finally {
        setUploading(false);
      }
    },
    [max, onChange, onError, photos],
  );

  const remove = (url: string) => onChange(photos.filter((p) => p.url !== url));

  const makePrimary = (url: string) => {
    const target = photos.find((p) => p.url === url);
    if (!target) return;
    onChange([target, ...photos.filter((p) => p.url !== url)]);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void upload(e.dataTransfer.files);
        }}
        className={cn(
          'rounded-xl border-2 border-dashed p-6 text-center transition-colors',
          dragging ? 'border-accent bg-accent-wash' : 'border-line bg-sunken',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          onChange={(e) => {
            if (e.target.files) void upload(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex flex-col items-center gap-2">
          {uploading ? (
            <Loader2 className="size-6 animate-spin text-accent" aria-hidden />
          ) : (
            <ImagePlus className="size-6 text-ink-muted" aria-hidden />
          )}
          <p className="text-sm text-ink">
            {uploading ? 'Uploading…' : 'Drop photos here'}
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="text-sm font-medium text-accent underline-offset-2 hover:underline disabled:opacity-50"
          >
            or choose files
          </button>
          <p className="max-w-sm text-xs text-ink-muted">
            The first photo is the cover. Location data is stripped from every upload,
            so a phone photo won&apos;t publish your address.
          </p>
        </div>
      </div>

      {photos.length > 0 ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {photos.map((photo, i) => (
            <div
              key={photo.url}
              className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-sunken"
            >
              <Image
                src={photo.url}
                alt={`Item photo ${i + 1}`}
                fill
                sizes="160px"
                className="object-cover"
              />

              {i === 0 ? (
                <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  Cover
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => makePrimary(photo.url)}
                  aria-label="Make cover photo"
                  title="Make cover photo"
                  className="absolute left-1 top-1 grid size-6 place-items-center rounded bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                >
                  <Star className="size-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => remove(photo.url)}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute right-1 top-1 grid size-6 place-items-center rounded bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
