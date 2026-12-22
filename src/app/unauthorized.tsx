import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Unauthorized() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-sm font-medium text-muted-foreground">401</p>
      <h1 className="text-2xl font-semibold tracking-tight">
        Please sign in to continue
      </h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        You need an account to view this page.
      </p>
      <div className="mt-2 flex gap-2">
        <Button asChild>
          <Link href="/sign-in">Sign in</Link>
        </Button>
        <Button variant="outline" asChild>
          <Link href="/sign-up">Create an account</Link>
        </Button>
      </div>
    </div>
  );
}
