import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { isAuthenticated } from "@/lib/auth";
import { Nav } from "./nav";

export default async function AppLayout({ children }: { children: ReactNode }) {
  if (!(await isAuthenticated())) {
    redirect("/login");
  }
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <Nav />
      {children}
    </div>
  );
}
