import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';

import { ToastProvider } from '@/components/toast';
import './globals.css';

const inter = localFont({ src: './fonts/inter-latin.woff2', variable: '--font-inter', weight: '100 900', display: 'swap' });
const bricolage = localFont({ src: './fonts/bricolage-latin.woff2', variable: '--font-bricolage', weight: '500 700', display: 'swap' });

export const metadata: Metadata = { title: { default: 'EchoOS', template: '%s · EchoOS' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

/* O tema escolhido entra antes da primeira pintura, para não piscar. */
const themeScript = `try{var t=localStorage.getItem('echo-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${bricolage.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
