import type { Metadata } from "next";
import { Geist_Mono, Lora, Space_Grotesk } from "next/font/google";
import "./globals.css";
import ServiceWorkerRegistration from "@/components/pwa/ServiceWorkerRegistration.client";
import { buildThemeInitScript } from "@/lib/theme";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Clara | Every home has context",
  description:
    "Book a trusted home cleaner in minutes. Just tell Clara what you need — she handles the rest.",
  icons: {
    icon: "/favicon.svg",
    apple: "/icon-512x512.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning={true}>
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: inline script prevents theme flash before hydration
          dangerouslySetInnerHTML={{
            __html: buildThemeInitScript(),
          }}
        />
      </head>
      <body
        className={`${spaceGrotesk.variable} ${lora.variable} ${geistMono.variable} antialiased`}
      >
        <ServiceWorkerRegistration />
        {children}
      </body>
    </html>
  );
}
