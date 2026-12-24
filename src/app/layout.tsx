import type { Metadata, Viewport } from "next";
import { Header, Footer } from "@/components/shell";
import { NetworkStatus } from "@/components/network-status";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Liftwork — Elevator manpower, connected",
    template: "%s | Liftwork",
  },
  description:
    "Find elevator project work, hire skilled technicians and connect with manpower vendors across India.",
  applicationName: "Liftwork",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Liftwork",
  },
};

export const viewport: Viewport = {
  themeColor: "#214b3f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <NetworkStatus />
        <Header />
        <main id="main">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
