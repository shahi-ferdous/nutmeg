/**
 * Background colours for initials avatars. Every entry is a full class string
 * so Tailwind picks it up. White text on each passes contrast for the bold
 * initials, in light and dark mode.
 *
 * Keep the length in step with migration 0018 (16).
 */
export const AVATAR_COLORS = [
  "bg-rose-600 text-white",
  "bg-sky-700 text-white",
  "bg-emerald-600 text-white",
  "bg-violet-600 text-white",
  "bg-amber-700 text-white",
  "bg-cyan-700 text-white",
  "bg-fuchsia-600 text-white",
  "bg-lime-700 text-white",
  "bg-indigo-600 text-white",
  "bg-orange-700 text-white",
  "bg-teal-700 text-white",
  "bg-pink-600 text-white",
  "bg-blue-600 text-white",
  "bg-green-700 text-white",
  "bg-purple-600 text-white",
  "bg-red-700 text-white",
] as const;

export const AVATAR_COLOR_COUNT = AVATAR_COLORS.length;

/** Stable fallback when no colour is stored: a hash of the user id. */
export function hashColorIndex(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % AVATAR_COLOR_COUNT;
}

export function avatarColorClass(
  userId: string | null | undefined,
  stored?: number | null,
): string {
  const index =
    typeof stored === "number" && stored >= 0 && stored < AVATAR_COLOR_COUNT
      ? stored
      : hashColorIndex(userId ?? "");
  return AVATAR_COLORS[index];
}

/** The least-used colour, lowest index first on a tie. */
export function leastUsedColor(counts: Map<number, number>): number {
  let best = 0;
  let bestCount = Infinity;
  for (let i = 0; i < AVATAR_COLOR_COUNT; i++) {
    const count = counts.get(i) ?? 0;
    if (count < bestCount) {
      best = i;
      bestCount = count;
    }
  }
  return best;
}
