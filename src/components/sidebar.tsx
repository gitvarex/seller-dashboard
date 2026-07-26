'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  ArrowLeftRight,
  LayoutDashboard,
  Menu,
  Package,
  Plus,
  Receipt,
  Settings,
  Store,
  Tag,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from './theme-toggle';

const NAV = [
  { href: '/', label: 'Dashboard', Icon: LayoutDashboard, exact: true },
  { href: '/inventory', label: 'Inventory', Icon: Package },
  { href: '/listings', label: 'Listings', Icon: Tag },
  { href: '/sales', label: 'Sales', Icon: Receipt },
  { href: '/transactions', label: 'Transactions', Icon: ArrowLeftRight },
  { href: '/settings', label: 'Settings', Icon: Settings },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col gap-0.5 px-3">
      {NAV.map(({ href, label, Icon, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
              active
                ? 'bg-accent-wash font-medium text-accent'
                : 'text-ink-secondary hover:bg-hover hover:text-ink',
            )}
          >
            <Icon className="size-4 shrink-0" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 px-6 py-5">
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink">
          <Store className="size-4" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-ink">
            Seller Dashboard
          </p>
          <p className="truncate text-[11px] text-ink-muted">Resale operations</p>
        </div>
      </div>

      <div className="px-3 pb-4">
        <Link
          href="/inventory/new"
          onClick={onNavigate}
          className={cn(
            'flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2',
            'text-sm font-medium text-accent-ink shadow-card transition-colors hover:bg-accent-hover',
          )}
        >
          <Plus className="size-4" />
          New item
        </Link>
      </div>

      <NavLinks onNavigate={onNavigate} />

      <div className="mt-auto flex items-center justify-between gap-2 px-5 py-4">
        <span className="text-[11px] text-ink-muted">Theme</span>
        <ThemeToggle />
      </div>
    </div>
  );
}

export function Sidebar() {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-plane/85 px-4 py-3 backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          className="grid size-8 place-items-center rounded-lg border border-line text-ink-secondary hover:bg-hover"
        >
          <Menu className="size-4" />
        </button>
        <span className="text-sm font-semibold tracking-tight">Seller Dashboard</span>
      </div>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setOpen(false)}
          />
          <div className="animate-in absolute inset-y-0 left-0 w-64 border-r border-line bg-surface shadow-overlay">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close navigation"
              className="absolute right-3 top-4 grid size-7 place-items-center rounded-md text-ink-muted hover:bg-hover hover:text-ink"
            >
              <X className="size-4" />
            </button>
            <SidebarBody onNavigate={() => setOpen(false)} />
          </div>
        </div>
      ) : null}

      {/* Desktop rail */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 border-r border-line bg-surface lg:block">
        <SidebarBody />
      </aside>
    </>
  );
}
