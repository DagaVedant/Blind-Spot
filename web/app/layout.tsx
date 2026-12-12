import localFont from "next/font/local";
import { Suspense } from "react";
import Nav from "../components/Nav";
import { DataProvider } from "../lib/store";
import "./globals.css";

// Lora for names and headings, Work Sans for everything else (both SIL OFL, licenses beside them)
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

export const metadata = {
  title: "CyberDivert",
  description: "Where ambulances go when a cyberattack takes a hospital offline.",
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
          {/* useSearchParams needs a Suspense boundary in a static export */}
          <Suspense>
            <Nav />
            <main id="main">{children}</main>
          </Suspense>
        </DataProvider>
      </body>
    </html>
  );
}
