import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BRAND } from "@/lib/brand";
import "./globals.css";

/*
 * Geist and Geist Mono, from files in this repository (SIL Open Font Licence, see
 * app/fonts/OFL.txt), cut down to the characters this site uses: 48 KB for both.
 *
 * They used to come from Google at build time, which meant a build failed whenever
 * Google could not be reached. `adjustFontFallback` metric-matches the system stack,
 * so a slow swap costs no layout shift.
 *
 * Geist Mono earns its place separately. Every file size in the product is set in it,
 * and drawn tabular figures hold a column of recomputing numbers still.
 */
const sans = localFont({
  src: "./fonts/Geist-latin.woff2",
  weight: "100 900",
  variable: "--font-geist-sans",
  display: "swap",
  adjustFontFallback: "Arial",
});

const mono = localFont({
  src: "./fonts/GeistMono-latin.woff2",
  weight: "100 900",
  variable: "--font-geist-mono",
  display: "swap",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: `${BRAND.name} ${BRAND.separator} ${BRAND.tagline}`,
  description:
    "Name a size limit and get files that land under it — for portal uploads that " +
    "reject anything over 200 KB, and for email that bounces attachments.",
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
    { media: "(prefers-color-scheme: light)", color: "#f5f6f8" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0e14" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
