import type {Metadata} from "next";
import "./globals.css";

export const metadata: Metadata = {
    title: "Mini PAAS",
    description: "MINI PAAS",
};

export default function RootLayout({children}: LayoutProps<"/">) {
    return (
        <html
            lang="en"
            className={`antialiased`}
        >
        <body className="">{children}</body>
        </html>
    );
}
