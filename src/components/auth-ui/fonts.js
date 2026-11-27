import { Barlow, Barlow_Condensed } from 'next/font/google';

export const bodyFont = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ft-body',
  display: 'swap',
});

export const displayFont = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-ft-display',
  display: 'swap',
});

/** Put on a wrapper element: exposes both font variables and sets the body face. */
export const fontClasses = `${bodyFont.variable} ${displayFont.variable}`;
