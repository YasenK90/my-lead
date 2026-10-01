import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await isAuthenticated()) {
    redirect("/dashboard");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50">
      <div className="flex flex-col items-center gap-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold text-zinc-900">Sol Monitor</h1>
          <p className="mt-1 text-sm text-zinc-500">Sign in to your lead pipeline</p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
