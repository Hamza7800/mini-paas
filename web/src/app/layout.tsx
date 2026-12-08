import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";
import { JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";

const jetbrainsMono = JetBrains_Mono({subsets:['latin'],variable:'--font-mono'});

export const metadata: Metadata = {
  title: "Mini PAAS",
  description: "MINI PAAS",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={cn("antialiased", "font-mono", jetbrainsMono.variable)} suppressHydrationWarning>
      <body cz-shortcut-listen="true" className="">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
