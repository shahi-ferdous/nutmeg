import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { markdownToDoc } from "@/lib/markdown";
import { apiToken } from "@/server/db/schema";
import { withTenant, tenantScope } from "@/server/db/tenant";
import { handleMcpRequest } from "@/server/mcp/handler";
import {
  createApiToken,
  listApiTokens,
  resolveApiToken,
  revokeApiToken,
} from "@/server/services/api-tokens";
import { createProject, listProjects } from "@/server/services/projects";
import { listTasks } from "@/server/services/tasks";
import { listComments } from "@/server/services/comments";
import { addMember, createUser, seedWorkspace } from "@/test/factories";
import { ownerDb } from "@/test/owner-db";

async function setup() {
  const owner = await createUser("Owner");
  const seeded = await seedWorkspace(owner, "Acme");
  const project = (await listProjects(seeded.ctx))[0];
  return { owner, ...seeded, project };
}

async function rpc(
  token: string | null,
  method: string,
  params?: unknown,
  id = 1,
) {
  const response = await handleMcpRequest(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    }),
  );
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const call = (token: string, name: string, args: unknown) =>
  rpc(token, "tools/call", { name, arguments: args });

describe("api tokens", () => {
  it("returns the plaintext once and stores only a hash", async () => {
    const { ctx } = await setup();
    const { token, record } = await createApiToken(ctx, {
      name: "Claude",
      scope: "write",
    });
    expect(token.startsWith("nmg_")).toBe(true);
    expect(JSON.stringify(record)).not.toContain(token);
    const list = await listApiTokens(ctx);
    expect(JSON.stringify(list)).not.toContain(token);
    expect(JSON.stringify(list)).not.toMatch(/tokenHash/);
  });

  it("only admins manage tokens", async () => {
    const { workspace, ctx } = await setup();
    const member = await createUser("Member");
    const m = await addMember(workspace, member, "member");
    const memberCtx = {
      ...ctx,
      user: { ...ctx.user, id: member.id },
      member: m,
    };
    await expect(
      createApiToken(memberCtx, { name: "x", scope: "read" }),
    ).rejects.toThrow(/admin/i);
  });

  it("rejects revoked, expired, unknown tokens and removed creators", async () => {
    const { ctx, workspace } = await setup();
    const { token, record } = await createApiToken(ctx, {
      name: "t",
      scope: "write",
    });
    expect(await resolveApiToken(token)).not.toBeNull();
    expect(await resolveApiToken("nmg_nonsense")).toBeNull();
    expect(await resolveApiToken("other")).toBeNull();

    await revokeApiToken(ctx, record.id);
    expect(await resolveApiToken(token)).toBeNull();

    const second = await createApiToken(ctx, { name: "t2", scope: "write" });
    await withTenant(tenantScope(ctx), (tx) =>
      tx
        .update(apiToken)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(apiToken.id, second.record.id)),
    );
    expect(await resolveApiToken(second.token)).toBeNull();

    const third = await createApiToken(ctx, { name: "t3", scope: "write" });
    await ownerDb`update workspace set status = 'suspended' where id = ${workspace.id}`;
    expect(await resolveApiToken(third.token)).toBeNull();
  });

  it("cannot see another workspace's tokens", async () => {
    const a = await setup();
    const otherOwner = await createUser("Other");
    const b = await seedWorkspace(otherOwner, "Other");
    const { token } = await createApiToken(a.ctx, {
      name: "a",
      scope: "write",
    });
    expect((await listApiTokens(b.ctx)).length).toBe(0);
    const resolved = await resolveApiToken(token);
    expect(resolved?.ctx.workspace.id).toBe(a.workspace.id);
  });
});

describe("mcp endpoint", () => {
  it("requires a valid bearer token", async () => {
    expect((await rpc(null, "tools/list")).status).toBe(401);
    expect((await rpc("nmg_bad", "tools/list")).status).toBe(401);
  });

  it("initializes and lists tools by scope", async () => {
    const { ctx } = await setup();
    const rw = await createApiToken(ctx, { name: "rw", scope: "write" });
    const ro = await createApiToken(ctx, { name: "ro", scope: "read" });

    const init = await rpc(rw.token, "initialize", {
      protocolVersion: "2025-06-18",
    });
    expect(init.body.result.serverInfo.name).toBe("nutmeg");

    const all = (await rpc(rw.token, "tools/list")).body.result.tools.map(
      (t: { name: string }) => t.name,
    );
    const readOnly = (await rpc(ro.token, "tools/list")).body.result.tools.map(
      (t: { name: string }) => t.name,
    );
    expect(all).toContain("create_task");
    expect(readOnly).not.toContain("create_task");
    expect(readOnly).toContain("search_tasks");
  });

  it("creates, searches, comments on and updates tasks by name", async () => {
    const { ctx, project } = await setup();
    const { token } = await createApiToken(ctx, {
      name: "Claude Desktop",
      scope: "write",
    });

    const made = await call(token, "create_task", {
      project: project.name,
      title: "Login fails on Safari",
      description: "## Steps\n- open /login\n- click **Sign in**",
      assignee: ctx.user.name,
      due: "2026-03-01",
    });
    expect(made.body.result.isError).toBe(false);

    const tasks = await listTasks(ctx, { projectId: project.id });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].assignee?.id).toBe(ctx.user.id);

    const found = await call(token, "search_tasks", { query: "Safari" });
    const id = /^([0-9a-f-]{36}) \|/.exec(
      found.body.result.content[0].text,
    )![1];

    await call(token, "add_comment", { task_id: id, text: "Seen in prod" });
    expect(await listComments(ctx, id)).toHaveLength(1);

    const upd = await call(token, "update_task", {
      task_id: id,
      assignee: "none",
      status: "done",
    });
    expect(upd.body.result.isError).toBe(false);
  });

  it("creates a batch, all or nothing, and explains bad names", async () => {
    const { ctx, project } = await setup();
    const { token } = await createApiToken(ctx, { name: "t", scope: "write" });

    const bad = await call(token, "create_tasks", {
      project: project.name,
      tasks: [{ title: "ok" }, { title: "bad", assignee: "Nobody Here" }],
    });
    expect(bad.body.result.isError).toBe(true);
    expect(bad.body.result.content[0].text).toMatch(/No member named/);
    expect(await listTasks(ctx, { projectId: project.id })).toHaveLength(0);

    const good = await call(token, "create_tasks", {
      project: project.name,
      tasks: [{ title: "one" }, { title: "two" }],
    });
    expect(good.body.result.isError).toBe(false);
    expect(await listTasks(ctx, { projectId: project.id })).toHaveLength(2);

    const unknown = await call(token, "create_task", {
      project: "Nope",
      title: "x",
    });
    expect(unknown.body.result.content[0].text).toMatch(
      /No project named "Nope"/,
    );
  });

  it("blocks writes for read-only tokens even if called directly", async () => {
    const { ctx, project } = await setup();
    const { token } = await createApiToken(ctx, { name: "ro", scope: "read" });
    const r = await call(token, "create_task", {
      project: project.name,
      title: "x",
    });
    expect(r.body.result.isError).toBe(true);
    expect(r.body.result.content[0].text).toMatch(/read-only/);
    expect(await listTasks(ctx, { projectId: project.id })).toHaveLength(0);
  });

  it("isolates workspaces: a token cannot touch another workspace's tasks", async () => {
    const a = await setup();
    const otherOwner = await createUser("Other");
    const b = await seedWorkspace(otherOwner, "Other");
    const bProject = await createProject(b.ctx, { name: "Only in B" });
    const { token } = await createApiToken(a.ctx, {
      name: "a",
      scope: "write",
    });

    const r = await call(token, "create_task", {
      project: bProject.name,
      title: "leak",
    });
    expect(r.body.result.isError).toBe(true);
    expect(await listTasks(b.ctx, { projectId: bProject.id })).toHaveLength(0);
  });

  it("returns protocol errors for unknown methods and tools", async () => {
    const { ctx } = await setup();
    const { token } = await createApiToken(ctx, { name: "t", scope: "write" });
    expect((await rpc(token, "nope")).body.error.code).toBe(-32601);
    expect((await call(token, "nope", {})).body.error.code).toBe(-32602);
  });
});

describe("markdownToDoc", () => {
  it("handles headings, lists, code, links and bold", () => {
    const doc = markdownToDoc(
      "# Title\n\ntext **b** and [x](https://a.dev)\n\n- one\n- two\n\n1. a\n\n```\ncode\n```",
    );
    const types = doc.content!.map((n) => n.type);
    expect(types).toEqual([
      "heading",
      "paragraph",
      "bulletList",
      "orderedList",
      "codeBlock",
    ]);
    const link = doc.content![1].content!.find(
      (n) => n.marks?.[0]?.type === "link",
    );
    expect(link?.marks?.[0].attrs?.href).toBe("https://a.dev");
  });

  it("does not turn unsafe link schemes into links", () => {
    const doc = markdownToDoc("[x](javascript:alert(1))");
    expect(JSON.stringify(doc)).not.toContain('"link"');
  });
});
