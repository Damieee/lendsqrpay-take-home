import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Toaster } from '@/components/atoms/sonner';
import { QueryProvider } from '@/providers/query-provider';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'LendsqrPay', template: '%s · LendsqrPay' },
  description: 'Wallets and loans for everyday Nigerians.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG">
      <body>
        <QueryProvider>
          {children}
          <Toaster />
        </QueryProvider>
      </body>
    </html>
  );
}
