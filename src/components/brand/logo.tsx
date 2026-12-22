import Image from "next/image";
import { cn } from "@/lib/utils";

/** The full Nutmeg wordmark. A light chip keeps it legible in dark mode. */
export function Logo({
  className,
  priority,
}: {
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/logo.png"
      alt="Nutmeg"
      width={798}
      height={186}
      priority={priority}
      unoptimized
      className={cn(
        "h-8 w-auto dark:rounded-md dark:bg-[#fff7ed] dark:px-2 dark:py-1",
        className,
      )}
    />
  );
}

/** The almond mark on its own, for tight spaces. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <Image
      src="/icon.png"
      alt="Nutmeg"
      width={370}
      height={370}
      unoptimized
      className={cn("size-7", className)}
    />
  );
}
