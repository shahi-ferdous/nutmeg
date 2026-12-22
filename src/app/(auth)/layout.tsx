import Link from "next/link";
import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center md:justify-start">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              N
            </span>
            Nutmeg
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-sidebar lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_70%_10%,color-mix(in_oklch,var(--brand)_18%,transparent),transparent)]" />
        <div className="relative flex h-full flex-col justify-between p-10">
          <div />
          <div className="flex flex-col gap-4">
            <p className="text-2xl font-semibold tracking-tight">
              Boards, lists and deadlines — without the ceremony.
            </p>
            <p className="max-w-md text-sm text-muted-foreground">
              Multi-tenant workspaces, per-project workflows, rich task
              descriptions and 2&nbsp;GB of attachment storage per workspace.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} Nutmeg
          </p>
        </div>
      </div>
    </div>
  );
}
