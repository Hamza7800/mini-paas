import Link from "next/link";
import { ReactNode } from "react";

const DashboardLayout = ({ children }: { children: ReactNode }) => {
  return (
    <>
      {/* <Link href={"/dashboard"}>Home</Link> */}
      {children}
    </>
  );
};

export default DashboardLayout;
