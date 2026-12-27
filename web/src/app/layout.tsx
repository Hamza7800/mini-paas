import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";
import { JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";

const jetbrainsMono = JetBrains_Mono({subsets:['latin'],variable:'--font-mono'});

export const metadata: Metadata = {
  title: "Mini-PaaS — Sandboxed Container Deployment Platform",
  description:
    "Self-hosted PaaS built with Next.js 16, FastAPI, Docker BuildKit, gVisor (runsc), and Traefik v3.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={cn("antialiased", "font-mono", jetbrainsMono.variable)} suppressHydrationWarning>
      <body cz-shortcut-listen="true" className="">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
