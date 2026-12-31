/** A board as the project page and task panels see it. */
export type BoardOption = { id: string; name: string; taskCount: number };

/** `"all"` shows every board of the project at once. */
export type BoardSelection = string | "all";
