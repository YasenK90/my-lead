"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Error({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="panel w-full max-w-md p-8 text-center">
        <span className="chip chip-bad">ERROR</span>
        <h1 className="page-title mt-4">Something failed</h1>
        <p className="mt-2 text-sm text-ink-2">
          The console hit an unexpected error. Retrying usually clears it; if
          it persists, check the worker logs.
        </p>
        <p className="micro mt-4 break-all">{error.digest ?? error.message}</p>
        <div className="mt-6 flex justify-center gap-3">
          <button type="button" onClick={() => retry()} className="btn btn-primary">
            Try again
          </button>
          <Link href="/dashboard" className="btn btn-ghost">
            Dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
