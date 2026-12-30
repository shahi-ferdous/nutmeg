/**
 * Seed demo data for an existing user.
 *
 *   pnpm db:seed you@example.com
 *
 * Runs on the owner connection so it can provision tenant rows without
 * juggling RLS settings. Sign up in the UI first, then seed.
 */
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  board,
  project,
  status,
  task,
  taskLink,
  taskType,
  user,
  workspace,
  workspaceMember,
} from "./schema";

const email = process.argv[2];

if (!email) {
  console.error("Usage: pnpm db:seed <email>");
  process.exit(1);
}

const connectionString =
  process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  console.error("DATABASE_ADMIN_URL (or DATABASE_URL) must be set");
  process.exit(1);
}

const client = postgres(connectionString, { max: 1, prepare: false });
const db = drizzle(client);

const DAY = 24 * 60 * 60 * 1000;

async function main() {
  const [account] = await db
    .select()
    .from(user)
    .where(eq(user.email, email))
    .limit(1);

  if (!account) {
    console.error(
      `No user with email ${email}. Sign up in the UI first, then re-run.`,
    );
    process.exit(1);
  }

  const existing = await db
    .select({ id: workspace.id })
    .from(workspace)
    .innerJoin(workspaceMember, eq(workspaceMember.workspaceId, workspace.id))
    .where(
      and(
        eq(workspaceMember.userId, account.id),
        eq(workspace.name, "Nutmeg Demo"),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    console.log("Demo workspace already exists — nothing to do.");
    await client.end();
    return;
  }

  const [ws] = await db
    .insert(workspace)
    .values({
      name: "Nutmeg Demo",
      slug: `nutmeg-demo-${Math.random().toString(36).slice(2, 8)}`,
      ownerId: account.id,
    })
    .returning();

  await db
    .insert(workspaceMember)
    .values({ workspaceId: ws.id, userId: account.id, role: "admin" });

  const types = await db
    .insert(taskType)
    .values([
      { workspaceId: ws.id, name: "Task", color: "#64748b" },
      { workspaceId: ws.id, name: "Bug", color: "#ef4444" },
      { workspaceId: ws.id, name: "Feature", color: "#8b5cf6" },
      { workspaceId: ws.id, name: "Chore", color: "#0ea5e9" },
    ])
    .returning();

  const typeByName = new Map(types.map((t) => [t.name, t.id]));

  async function makeProject(
    name: string,
    description: string,
    columns: {
      name: string;
      category: "todo" | "in_progress" | "done";
      color: string;
    }[],
  ) {
    const [created] = await db
      .insert(project)
      .values({ workspaceId: ws.id, name, description, createdBy: account.id })
      .returning();

    const statuses = await db
      .insert(status)
      .values(
        columns.map((column, index) => ({
          workspaceId: ws.id,
          projectId: created.id,
          name: column.name,
          category: column.category,
          color: column.color,
          sortOrder: index,
          isDefault: index === 0,
        })),
      )
      .returning();

    const [general] = await db
      .insert(board)
      .values({
        workspaceId: ws.id,
        projectId: created.id,
        name: "General",
        createdBy: account.id,
      })
      .returning();

    return { project: created, statuses, board: general };
  }

  const website = await makeProject(
    "Website redesign",
    "Marketing site refresh",
    [
      { name: "Backlog", category: "todo", color: "#94a3b8" },
      { name: "Design", category: "in_progress", color: "#8b5cf6" },
      { name: "Build", category: "in_progress", color: "#3b82f6" },
      { name: "Shipped", category: "done", color: "#22c55e" },
    ],
  );

  const mobile = await makeProject("Mobile app", "iOS and Android", [
    { name: "To Do", category: "todo", color: "#94a3b8" },
    { name: "In Progress", category: "in_progress", color: "#3b82f6" },
    { name: "Done", category: "done", color: "#22c55e" },
  ]);

  const doc = (text: string) => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

  const seeded = await db
    .insert(task)
    .values([
      {
        workspaceId: ws.id,
        projectId: website.project.id,
        boardId: website.board.id,
        statusId: website.statuses[0].id,
        title: "Audit current analytics setup",
        description: doc(
          "Check which events we actually need before rebuilding.",
        ),
        taskTypeId: typeByName.get("Chore"),
        assigneeId: account.id,
        deadline: new Date(Date.now() + 5 * DAY),
        rank: 1024,
        createdBy: account.id,
      },
      {
        workspaceId: ws.id,
        projectId: website.project.id,
        boardId: website.board.id,
        statusId: website.statuses[1].id,
        title: "Design the new pricing page",
        description: doc("Three tiers, annual toggle, comparison table."),
        taskTypeId: typeByName.get("Feature"),
        assigneeId: account.id,
        deadline: new Date(Date.now() + 2 * DAY),
        rank: 2048,
        createdBy: account.id,
      },
      {
        workspaceId: ws.id,
        projectId: website.project.id,
        boardId: website.board.id,
        statusId: website.statuses[2].id,
        title: "Fix hero overlap on mobile",
        description: doc("The headline collides with the CTA below 380px."),
        taskTypeId: typeByName.get("Bug"),
        assigneeId: account.id,
        deadline: new Date(Date.now() - DAY),
        rank: 3072,
        createdBy: account.id,
      },
      {
        workspaceId: ws.id,
        projectId: website.project.id,
        boardId: website.board.id,
        statusId: website.statuses[3].id,
        title: "Set up the deployment pipeline",
        taskTypeId: typeByName.get("Chore"),
        assigneeId: account.id,
        rank: 4096,
        createdBy: account.id,
      },
      {
        workspaceId: ws.id,
        projectId: mobile.project.id,
        boardId: mobile.board.id,
        statusId: mobile.statuses[0].id,
        title: "Draft the onboarding flow",
        taskTypeId: typeByName.get("Feature"),
        deadline: new Date(Date.now() + 9 * DAY),
        rank: 1024,
        createdBy: account.id,
      },
      {
        workspaceId: ws.id,
        projectId: mobile.project.id,
        boardId: mobile.board.id,
        statusId: mobile.statuses[1].id,
        title: "Crash on cold start (Android 14)",
        description: doc(
          "Stack trace points at the notification permission prompt.",
        ),
        taskTypeId: typeByName.get("Bug"),
        assigneeId: account.id,
        deadline: new Date(Date.now() + DAY),
        rank: 2048,
        createdBy: account.id,
      },
    ])
    .returning();

  // A dependency: the design must land before the build task is finished.
  await db.insert(taskLink).values({
    workspaceId: ws.id,
    sourceTaskId: seeded[1].id,
    targetTaskId: seeded[2].id,
    linkType: "blocks",
    createdBy: account.id,
  });

  console.log(`Seeded "Nutmeg Demo" for ${email}`);
  console.log(`  workspace: /w/${ws.slug}`);
  console.log(`  ${seeded.length} tasks across 2 projects`);

  await client.end();
}

main().catch(async (error) => {
  console.error(error);
  await client.end();
  process.exit(1);
});
