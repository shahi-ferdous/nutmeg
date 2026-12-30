"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { avatarColorClass } from "@/lib/avatar-colors";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/** userId → stored palette index, for everyone in the current workspace. */
const AvatarColorContext = createContext<Record<string, number | null>>({});

export function AvatarColorProvider({
  colors,
  children,
}: {
  colors: Record<string, number | null>;
  children: ReactNode;
}) {
  return (
    <AvatarColorContext.Provider value={colors}>
      {children}
    </AvatarColorContext.Provider>
  );
}

export function useAvatarColorClass(userId: string | null | undefined) {
  const colors = useContext(AvatarColorContext);
  return avatarColorClass(userId, userId ? colors[userId] : null);
}

/**
 * A person's photo, or their initials on their own colour. The colour comes
 * from the workspace's member list, so it is the same on every card, comment
 * and table.
 */
export function UserAvatar({
  userId,
  name,
  image,
  className,
  fallbackClassName,
  size,
}: {
  userId: string | null | undefined;
  name: string;
  image?: string | null;
  className?: string;
  fallbackClassName?: string;
  size?: "default" | "sm" | "lg";
}) {
  const color = useAvatarColorClass(userId);
  return (
    <Avatar className={className} size={size}>
      {image ? <AvatarImage src={image} alt="" /> : null}
      <AvatarFallback
        className={cn("font-medium", color, fallbackClassName)}
        title={name}
      >
        {initialsOf(name)}
      </AvatarFallback>
    </Avatar>
  );
}
