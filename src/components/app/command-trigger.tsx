"use client";

import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OPEN_COMMAND_PALETTE_EVENT } from "@/components/app/command-palette";

export function CommandTrigger() {
  return (
    <Button
      variant="outline"
      size="sm"
      className="gap-2 text-muted-foreground"
      onClick={() =>
        document.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT))
      }
    >
      <SearchIcon />
      <span className="hidden sm:inline">Search</span>
      <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] sm:inline">
        ⌘K
      </kbd>
    </Button>
  );
}
