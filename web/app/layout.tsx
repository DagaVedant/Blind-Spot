import localFont from "next/font/local";
import { Suspense } from "react";
import Nav from "../components/Nav";
import { DataProvider } from "../lib/store";
import "./globals.css";


const serif = localFont({
  src: [
    { path: "./fonts/Lora-Regular.ttf", weight: "400" },
    { path: "./fonts/Lora-Bold.ttf", weight: "700" },
  ],
  variable: "--serif",
});
const sans = localFont({
  src: [
    { path: "./fonts/WorkSans-Regular.ttf", weight: "400" },
    { path: "./fonts/WorkSans-Bold.ttf", weight: "700" },
  ],
  variable: "--sans",
});

// share previews need absolute URLs: set SITE_URL when building for a host other than Vercel
const site =
  process.env.SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "Where ambulances go when a cyberattack takes a hospital offline.";

export const metadata = {
  metadataBase: new URL(site),
  title: "CyberDivert",
  description,
  openGraph: { title: "CyberDivert", description, type: "website", images: [{ url: "/og.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image" },
};
export const viewport = { themeColor: "#ffffff" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <head>
        <link rel="preconnect" href="https://server.arcgisonline.com" />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <DataProvider>
          
          <Suspense>
            <Nav />
            <main id="main" tabIndex={-1}>{children}</main>
          </Suspense>
        </DataProvider>
      </body>
    </html>
  );
}
