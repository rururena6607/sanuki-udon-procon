import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'うどん収集 ビジュアライザ',
  description: 'プロコン競技『うどん収集』の六角マップ・対戦ビジュアライザ（Next.js / Vercel）',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
