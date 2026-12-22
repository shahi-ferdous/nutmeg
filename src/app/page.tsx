import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRightIcon,
  Columns3Icon,
  ShieldCheckIcon,
  SparklesIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentUser } from "@/server/auth-guard";
import { listWorkspacesForUser } from "@/server/services/workspaces";

const FEATURES = [
  {
    icon: Columns3Icon,
    title: "Board & list views",
    description:
      "Drag tasks across per-project status columns, or work through a dense list. Assign, reorder and reschedule in a click.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Strictly multi-tenant",
    description:
      "Every workspace is isolated at the database level, with row-level security and role-based access for admins and members.",
  },
  {
    icon: SparklesIcon,
    title: "Rich task detail",
    description:
      "Tiptap descriptions with pasted images, task types, deadlines, dependency links and image attachments on your own S3-compatible storage.",
  },
];

export default async function HomePage() {
  const user = await getCurrentUser();

  if (user) {
    const workspaces = await listWorkspacesForUser(user.id);
    if (workspaces.length > 0) {
      redirect(`/w/${workspaces[0].slug}`);
    }
    redirect("/onboarding");
  }

  return (
    <div className="flex min-h-svh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 font-semibold">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            N
          </span>
          Nutmeg
        </div>
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <Button variant="ghost" asChild>
            <Link href="/sign-in">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/sign-up">Get started</Link>
          </Button>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6">
        <section className="flex flex-col items-center gap-6 py-20 text-center md:py-28">
          <span className="rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
            Fast, focused task management
          </span>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance md:text-6xl">
            Everything your team needs to ship, and nothing it doesn&apos;t.
          </h1>
          <p className="max-w-xl text-lg text-muted-foreground text-balance">
            Create a workspace, invite your team, and start moving work forward
            on boards that stay out of your way.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button size="lg" asChild>
              <Link href="/sign-up">
                Create a workspace
                <ArrowRightIcon />
              </Link>
            </Button>
            <Button size="lg" variant="outline" asChild>
              <Link href="/sign-in">I already have an account</Link>
            </Button>
          </div>
        </section>

        <section className="grid gap-4 pb-24 md:grid-cols-3">
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              className="rounded-xl bg-card p-6 ring-1 ring-foreground/10"
            >
              <feature.icon className="size-5 text-brand" />
              <h2 className="mt-4 font-medium">{feature.title}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {feature.description}
              </p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-border/60 py-6">
        <p className="text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} Nutmeg
        </p>
      </footer>
    </div>
  );
}
