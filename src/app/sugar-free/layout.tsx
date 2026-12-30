import type { Metadata, Viewport } from 'next';
import { Barlow_Semi_Condensed } from 'next/font/google';

const barlow = Barlow_Semi_Condensed({
  weight: ['300', '400'],
  subsets: ['latin'],
  variable: '--font-sugar-label',
});

export const metadata: Metadata = {
  title: 'Sugar Free Day Counter',
  description: 'Count your sugar-free days with Synapse. Every finished day drops one more cube on the pile.',
  alternates: { canonical: 'https://synapse-fit.vercel.app/sugar-free' },
};

export const viewport: Viewport = { themeColor: '#151515' };

export default function SugarFreeLayout({ children }: { children: React.ReactNode }) {
  return <div className={barlow.variable}>{children}</div>;
}
