"use client";

import { usePathname } from "next/navigation";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

function resolveTitle(pathname: string): string {
  if (pathname === "/dashboard") return "Overview";
  if (pathname === "/dashboard/projects/new") return "New Project";
  if (pathname.includes("/deployments/")) return "Deployment";
  if (pathname.endsWith("/environment")) return "Environment Variables";
  if (pathname.startsWith("/dashboard/projects/")) return "Project Overview";
  if (pathname.startsWith("/dashboard/projects")) return "Projects";
  return "Dashboard";
}

export function SiteHeader() {
  const pathname = usePathname();
  const title = resolveTitle(pathname);

  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b bg-background/80 backdrop-blur-sm transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height)">
      <div className="flex w-full items-center gap-2 px-4 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="mx-1.5 data-[orientation=vertical]:h-4"
        />
        <span className="text-sm font-medium text-foreground">{title}</span>
      </div>
    </header>
  );
}
