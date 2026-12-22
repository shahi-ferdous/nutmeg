import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">
        We couldn&apos;t find that page
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        The page may have been moved, or you may not have access to it.
      </p>
      <Button asChild className="mt-2">
        <Link href="/">Back to Nutmeg</Link>
      </Button>
    </div>
  );
}
