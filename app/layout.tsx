import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/provider";
import { AutoLinkAssistant } from "@/components/chat/auto-link-assistant";
import { MobileBridgeProvider } from "@/components/mobile/MobileBridgeProvider";
import { MobileTabBar } from "@/components/mobile/MobileTabBar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AutoLink - Drive. Connect. Grow.",
  description: "Rent cars, hire drivers, inspect in 3D, and track live trips with alerts.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "AutoLink",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <MobileBridgeProvider>
          <Providers>{children}</Providers>
          {/* Outside the transition router on purpose: the router wraps page
              content in transformed layers, and a fixed element inside a
              transformed ancestor is positioned against that ancestor instead
              of the viewport (which breaks the floating button on iOS). */}
          <AutoLinkAssistant />
          <MobileTabBar />
        </MobileBridgeProvider>
      </body>
    </html>
  );
}
