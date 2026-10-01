import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { isAuthenticated } from "@/lib/auth";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!(await isAuthenticated())) {
    redirect("/login");
  }
  return (
    <div className="flex min-h-screen bg-bg text-ink">
      <Nav />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
