"use client";

import { Button } from "@heroui/react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

export function ThemeSwitcher() {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const { resolvedTheme, setTheme, theme } = useTheme();

  if (!mounted) return null;

  const activeTheme = theme === "system" ? resolvedTheme : theme;

  return (
    <div className="flex items-center gap-1.5">
      <Button
        size="sm"
        variant={activeTheme === "light" && theme !== "system" ? "primary" : "secondary"}
        onPress={() => setTheme("light")}
      >
        Light
      </Button>
      <Button
        size="sm"
        variant={activeTheme === "dark" && theme !== "system" ? "primary" : "secondary"}
        onPress={() => setTheme("dark")}
      >
        Dark
      </Button>
      <Button
        size="sm"
        variant={theme === "system" ? "primary" : "secondary"}
        onPress={() => setTheme("system")}
      >
        System
      </Button>
    </div>
  );
}
