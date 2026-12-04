import type { Metadata } from 'next';
import { IBM_Plex_Mono, Noto_Sans_JP, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const notoSansJp = Noto_Sans_JP({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-sans-jp',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ミス・クレーム管理台帳',
  description:
    '社内向けのミス・クレーム管理台帳。期ごとの集計管理、原因追及・対応状況の更新、Googleドライブへの資料保存・閲覧に対応。',
  openGraph: {
    title: 'ミス・クレーム管理台帳',
    description:
      '社内向けのミス・クレーム管理台帳。期ごとの集計管理、原因追及・対応状況の更新、Googleドライブへの資料保存・閲覧に対応。',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ミス・クレーム管理台帳',
    description:
      '社内向けのミス・クレーム管理台帳。期ごとの集計管理、原因追及・対応状況の更新、Googleドライブへの資料保存・閲覧に対応。',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ja"
      className={`${plusJakarta.variable} ${notoSansJp.variable} ${ibmPlexMono.variable}`}
    >
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
