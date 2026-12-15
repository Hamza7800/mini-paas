"use client";

import {IconCirclePlusFilled, IconMail, type Icon, IconBell} from "@tabler/icons-react";

import {Button} from "@/components/ui/button";
import {
    SidebarGroup,
    SidebarGroupContent,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar";
import {useRouter} from "nextjs-toploader/app";

export function NavMain({
                            items,
                        }: {
    items: {
        title: string;
        url: string;
        icon?: Icon;
    }[];
}) {
    const router = useRouter();
    return (
        <SidebarGroup>
            <SidebarGroupContent className="flex flex-col gap-2">
                <SidebarMenu>
                    <SidebarMenuItem className="flex items-center gap-2">
                        <SidebarMenuButton
                            onClick={() => {
                                router.push("/dashboard/projects/new");
                            }}
                            tooltip="New Project"
                            className="min-w-8 bg-primary text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground"
                        >
                            <IconCirclePlusFilled/>
                            <span>New Project</span>
                        </SidebarMenuButton>
                        <SidebarMenuButton
                            className="size-8 flex items-center justify-center group-data-[collapsible=icon]:opacity-0"
                            variant="outline"
                        >
                            <IconBell/>
                            {/*<span className="sr-only">Notifications</span>*/}
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
                <SidebarMenu>
                    {items.map((item) => (
                        <SidebarMenuItem key={item.title}>
                            <SidebarMenuButton
                                onClick={() => {
                                    router.push(`/dashboard/${item.url}`);
                                }}
                                tooltip={item.title}
                            >
                                {item.icon && <item.icon/>}
                                <span>{item.title}</span>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    ))}
                </SidebarMenu>
            </SidebarGroupContent>
        </SidebarGroup>
    );
}
