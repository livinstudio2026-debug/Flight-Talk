// Flight Talk - developed by Livinkumar as Leo Web Developer and Tutor

import './globals.css';
import SiteFooter from '@/components/SiteFooter';

export const metadata = {
  title: 'Flight Talk',
  description: 'Flight-based communication software for airline ground staff',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-900 antialiased">
        <div className="flex-1">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
