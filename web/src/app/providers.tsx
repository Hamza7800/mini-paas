"use client";
import ReactQueryProvider from "@/components/providers/react-query";
// import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Toast } from "@heroui/react";
import NextTopLoader from "nextjs-toploader";
import type { ReactNode } from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { TooltipProvider } from "@/components/ui/tooltip";

const Providers = ({ children }: { children: ReactNode }) => {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <ReactQueryProvider>
        <TooltipProvider>{children}</TooltipProvider>
        <Toast.Provider placement="bottom end" />
        <NextTopLoader />
      </ReactQueryProvider>
    </NextThemesProvider>
  );
};

export default Providers;
