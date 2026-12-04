import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Mini PAAS",
  description: "MINI PAAS",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`antialiased`}>
      <body cz-shortcut-listen="true" className="">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
