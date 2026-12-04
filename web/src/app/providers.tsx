"use client";
import ReactQueryProvider from "@/components/providers/react-query";
// import { NuqsAdapter } from "nuqs/adapters/next/app";
import { Toast } from "@heroui/react";
import NextTopLoader from "nextjs-toploader";
import type { ReactNode } from "react";

const Providers = ({ children }: { children: ReactNode }) => {
  return (
    <>
      <ReactQueryProvider>
        <>{children}</>
        <Toast.Provider placement="bottom end" />
        <NextTopLoader />
      </ReactQueryProvider>
    </>
  );
};

export default Providers;
