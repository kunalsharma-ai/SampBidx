import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./work.css";
import "./ep.css";
import "./company.css";
import "./hub.css";
import "./catalogue.css";
import "./profile360.css";
import "./feedback.css";
import "./guide.css";
import "./quotes.css";
import "./external.css";
import { COVER } from "@/lib/welcome";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "SampBidX", template: "%s · SampBidX" },
  description: "Every Industry. Every Bid. One Intelligent Platform.",
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/favicon.ico" }], apple: "/apple-touch-icon-180.png" },
};
export const viewport: Viewport = { themeColor: "#0f172a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: COVER }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
