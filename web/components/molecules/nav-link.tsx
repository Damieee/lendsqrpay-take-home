'use client';

import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

interface NavLinkProps {
  href: string;
  label: string;
  icon: LucideIcon;
}

export function NavLink({ href, label, icon: Icon }: NavLinkProps) {
  const pathname = usePathname();
  const active = href === '/' ? pathname === '/' : pathname.startsWith(href);

  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors',
        active ? 'bg-background text-foreground ring-1 ring-border' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className={cn('size-[18px]', active && 'text-brand')} />
      {label}
    </Link>
  );
}
