import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Session } from "@/components/app/Session";
import { BRAND } from "@/lib/brand";
import { SITE_URL } from "@/lib/site";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "./globals.css";

/*
 * Archivo, from a file in this repository (SIL Open Font Licence, see app/fonts/OFL.txt),
 * cut down to the characters and the range of widths this site uses: 42 KB, one file.
 *
 * One family does every job. Condensed and heavy it is the numeral on a measuring tape;
 * at its normal width it is the text. The system font is metric-matched underneath, so a
 * slow connection sees words straight away and nothing moves when the file arrives.
 */
const archivo = localFont({
  src: "./fonts/Archivo.woff2",
  weight: "400 750",
  declarations: [{ prop: "font-stretch", value: "75% 112%" }],
  variable: "--font-archivo",
  display: "swap",
  adjustFontFallback: "Arial",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${BRAND.name} ${BRAND.separator} ${BRAND.tagline}`, template: `%s ${BRAND.separator} ${BRAND.name}` },
  applicationName: BRAND.name,
  icons: { icon: "/icon.svg", apple: "/icons/touch.png" },
  description:
    "Get photos and PDFs under the size limit of an exam form or an email. Each file is measured before you save it, and nothing leaves your device.",
};

/**
 * The two lines that decide whether a phone treats this as a page or as an app.
 *
 * `viewportFit: "cover"` lets the layout reach under the notch and the home
 * indicator, which is what makes `env(safe-area-inset-bottom)` report anything at
 * all — without it the action bar's padding is zero and the button sits in the
 * swipe area, where every third tap is a gesture instead.
 *
 * `themeColor` paints the browser's own chrome to match the canvas, so the address
 * bar stops being a grey stripe above somebody's document. It has to be declared per
 * scheme: one value means a light bar over a dark page for half the audience.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f1f2ef" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0e0c" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={archivo.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Session>{children}</Session>
      </body>
    </html>
  );
}
