import { redirect } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { LoginForm } from "./login-form";

export default async function LoginPage() {
  if (await isAuthenticated()) {
    redirect("/dashboard");
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-bg px-4">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 h-[42rem] w-[42rem] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-70"
        style={{
          background:
            "radial-gradient(circle, rgba(255,169,46,0.16) 0%, rgba(255,122,26,0.05) 40%, transparent 70%)",
        }}
      />
      <div className="relative flex w-full max-w-sm flex-col items-center gap-7">
        <div className="flex flex-col items-center gap-3 text-center">
          <svg
            width="44"
            height="44"
            viewBox="0 0 48 48"
            fill="none"
            aria-hidden
          >
            <defs>
              <linearGradient id="sun" x1="0" y1="0" x2="48" y2="48">
                <stop offset="0%" stopColor="#FFD166" />
                <stop offset="100%" stopColor="#FF7A1A" />
              </linearGradient>
            </defs>
            <circle cx="24" cy="24" r="10" fill="url(#sun)" />
            <g stroke="url(#sun)" strokeWidth="2.5" strokeLinecap="round">
              <path d="M24 4v7" />
              <path d="M24 37v7" />
              <path d="M4 24h7" />
              <path d="M37 24h7" />
              <path d="M9.9 9.9l5 5" />
              <path d="M33.1 33.1l5 5" />
              <path d="M38.1 9.9l-5 5" />
              <path d="M14.9 33.1l-5 5" />
            </g>
          </svg>
          <div>
            <h1 className="text-lg font-semibold uppercase tracking-[0.3em] text-ink">
              Sol Monitor
            </h1>
            <p className="mt-1.5 text-[13px] text-ink-2">
              Sign in to your lead pipeline
            </p>
          </div>
        </div>
        <div className="panel w-full p-6 shadow-[0_0_60px_-20px_rgba(255,169,46,0.35)]">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
