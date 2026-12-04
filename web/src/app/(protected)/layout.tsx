import { auth } from "@/server/better-auth/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ReactNode } from "react";

const ProtectedLayout = async ({ children }: { children: ReactNode }) => {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect("/auth/login");
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* <Navbar
            user={{
                name: session.user.name,
                email: session.user.email,
            }}
        /> */}
      <div className="flex-1">{children}</div>
    </div>
  );
};

export default ProtectedLayout;
