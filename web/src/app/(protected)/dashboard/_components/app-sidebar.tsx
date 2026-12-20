"use client";

import * as React from "react";
import {
  IconContainer,
  IconDashboard,
  IconFolder,
} from "@tabler/icons-react";
import { useRouter } from "nextjs-toploader/app";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  NavItem,
  NavMain,
} from "@/app/(protected)/dashboard/_components/nav-main";
import { NavUser } from "@/app/(protected)/dashboard/_components/nav-user";
import { authClient } from "@/server/better-auth/auth-client";

const navItems: NavItem[] = [
  {
    title: "Overview",
    url: "/dashboard",
    icon: IconDashboard,
    exact: true,
  },
  {
    title: "Projects",
    url: "/dashboard/projects",
    icon: IconFolder,
  },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const { data: userData, isPending } = authClient.useSession();
  const router = useRouter();

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => router.push("/dashboard")}
              className="data-[slot=sidebar-menu-button]:p-1.5!"
            >
              <IconContainer className="size-5! text-primary" />
              <span className="text-base font-semibold tracking-tight">
                Mini-PaaS
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navItems} />
      </SidebarContent>
      {userData?.user && !isPending && (
        <SidebarFooter>
          <NavUser user={userData.user} />
        </SidebarFooter>
      )}
    </Sidebar>
  );
}
