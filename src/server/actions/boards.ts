"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ok, runAction, type ActionResult } from "@/lib/result";
import { boardNameSchema } from "@/lib/validators";
import { requireMembership } from "@/server/auth-guard";
import type { Board } from "@/server/db/schema";
import {
  createBoard,
  deleteBoard,
  renameBoard,
} from "@/server/services/boards";

// Any member can add a board to a project (projects themselves stay
// admin-only). A board can be renamed or deleted by an admin or by the person
// who created it; the service checks that.

export async function createBoardAction(input: {
  slug: string;
  projectId: string;
  name: string;
}): Promise<ActionResult<Board>> {
  return runAction(async () => {
    const projectId = z.uuid().parse(input.projectId);
    const name = boardNameSchema.parse(input.name);
    const ctx = await requireMembership(input.slug);
    const created = await createBoard(ctx, { projectId, name });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(created);
  });
}

export async function renameBoardAction(input: {
  slug: string;
  boardId: string;
  name: string;
}): Promise<ActionResult<undefined>> {
  return runAction(async () => {
    const boardId = z.uuid().parse(input.boardId);
    const name = boardNameSchema.parse(input.name);
    const ctx = await requireMembership(input.slug);
    await renameBoard(ctx, { boardId, name });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok();
  });
}

export async function deleteBoardAction(input: {
  slug: string;
  boardId: string;
  moveToBoardId: string;
}): Promise<ActionResult<{ movedTasks: number }>> {
  return runAction(async () => {
    const boardId = z.uuid().parse(input.boardId);
    const moveToBoardId = z.uuid().parse(input.moveToBoardId);
    const ctx = await requireMembership(input.slug);
    const result = await deleteBoard(ctx, { boardId, moveToBoardId });
    revalidatePath(`/w/${input.slug}`, "layout");
    return ok(result);
  });
}
