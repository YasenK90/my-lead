import Link from "next/link";

export default function NotFound() {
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
      <div className="relative flex w-full max-w-md flex-col items-center gap-5 text-center">
        <span className="chip chip-solar">404</span>
        <h1 className="page-title">Page not found</h1>
        <p className="max-w-sm text-sm text-ink-2">
          This URL is not on the map. Check the address or head back to the
          dashboard.
        </p>
        <div className="flex gap-3">
          <Link href="/dashboard" className="btn btn-primary">
            Back to dashboard
          </Link>
          <Link href="/login" className="btn btn-ghost">
            Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
