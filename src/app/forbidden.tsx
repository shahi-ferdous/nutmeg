import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Forbidden() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">403</p>
      <h1 className="text-2xl font-semibold tracking-tight">
        You don&apos;t have access to this
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        This area is limited to workspace admins. Ask an admin if you need
        access.
      </p>
      <Button asChild className="mt-2">
        <Link href="/">Back to Nutmeg</Link>
      </Button>
    </div>
  );
}
