"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CheckCircle2Icon, Loader2Icon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  FIELD_LABELS,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  TEMPLATE_CSV,
  autoMapColumns,
  cellToString,
  failedRowsCsv,
  mapRows,
  type ColumnMapping,
  type ImportField,
} from "@/lib/import-sheet";
import { createTasksBatchAction } from "@/server/actions/tasks";
import type { BulkData } from "@/server/services/bulk-data";

const SELECT =
  "h-9 rounded-lg border border-input bg-background px-2.5 text-sm";
const MAX_BYTES = 5 * 1024 * 1024;
const CHUNK = 100;

type Parsed = { headers: string[]; rows: string[][] };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

async function parseFile(file: File): Promise<Parsed> {
  let grid: string[][];
  if (/\.csv$/i.test(file.name)) {
    const Papa = (await import("papaparse")).default;
    const text = await file.text();
    const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
      skipEmptyLines: "greedy",
    });
    grid = result.data.map((r) => r.map(cellToString));
  } else if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsx } =
      await import("read-excel-file/universal-single-thread");
    const sheets = await readXlsx(file);
    const first = sheets[0]?.data ?? [];
    grid = first.map((r) => r.map(cellToString));
  } else {
    throw new Error("Upload an .xlsx or .csv file.");
  }
  grid = grid.filter((r) => r.some((c) => c.trim()));
  if (grid.length < 2)
    throw new Error("The file needs a header row and at least one data row.");
  const width = Math.max(...grid.map((r) => r.length));
  const pad = (r: string[]) =>
    Array.from({ length: width }, (_, i) => r[i] ?? "");
  const [head, ...rows] = grid.map(pad);
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `That file has ${rows.length} rows. The limit is ${MAX_IMPORT_ROWS}.`,
    );
  }
  return {
    headers: head.map((h, i) => h.trim() || `Column ${i + 1}`),
    rows,
  };
}

export function ImportWizard({
  slug,
  projects,
  members,
  taskTypes,
}: { slug: string } & BulkData) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [boardId, setBoardId] = useState(projects[0]?.boards[0]?.id ?? "");
  const [assigneeId, setAssigneeId] = useState("");
  const [skipBad, setSkipBad] = useState(true);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{
    created: number;
    failed: { headers: string[]; rows: string[][]; reason: string };
  } | null>(null);

  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  const board =
    project?.boards.find((b) => b.id === boardId) ?? project?.boards[0];

  const preview = useMemo(() => {
    if (!parsed || !mapping || !project) return [];
    return mapRows(parsed.rows, mapping, {
      members,
      taskTypes,
      statuses: project.statuses,
      defaults: {
        statusId: project.statuses[0].id,
        assigneeId: assigneeId || null,
        taskTypeId: null,
      },
    });
  }, [parsed, mapping, project, members, taskTypes, assigneeId]);

  const valid = preview.filter((r) => r.item);
  const invalid = preview.filter((r) => !r.item && r.error !== "Empty row");

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES)
      return void toast.error("That file is over 5 MB.");
    try {
      const data = await parseFile(file);
      setParsed(data);
      setMapping(autoMapColumns(data.headers));
      setFileName(file.name);
      setStep(2);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read that file.");
    }
  }

  async function run() {
    if (!project || !parsed) return;
    if (invalid.length > 0 && !skipBad)
      return void toast.error("Fix or skip the invalid rows first.");
    setStep(4);
    setRunning(true);
    setProgress(0);
    const rows = valid;
    let created = 0;
    const failedRows: string[][] = invalid.map((r) => r.source);
    let reason = invalid.length ? "Missing title" : "";
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const response = await createTasksBatchAction({
        slug,
        projectId: project.id,
        statusId: project.statuses[0].id,
        boardId: board?.id ?? null,
        items: chunk.map((r) => ({
          title: r.item!.title,
          description: r.item!.description,
          taskTypeId: r.item!.taskTypeId,
          assigneeId: r.item!.assigneeId,
          statusId: r.item!.statusId,
          deadline: r.item!.deadline,
        })),
      });
      if (response.ok) created += chunk.length;
      else {
        failedRows.push(...chunk.map((r) => r.source));
        reason = response.error;
      }
      setProgress(Math.min(rows.length, i + CHUNK));
    }
    setRunning(false);
    setResult({
      created,
      failed: { headers: parsed.headers, rows: failedRows, reason },
    });
  }

  if (projects.length === 0) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        Create a project first. Imports add tasks to a project.
      </p>
    );
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5 p-4 sm:p-6">
      <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground">
        {["Upload", "Match columns", "Review", "Import"].map((label, i) => (
          <li
            key={label}
            className={`rounded-full px-2.5 py-1 ${step === i + 1 ? "bg-primary text-primary-foreground" : "bg-muted"}`}
          >
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 1 ? (
        <div className="flex flex-col items-start gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
          <label className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground hover:bg-muted/50">
            <UploadIcon className="size-5" />
            Choose an .xlsx or .csv file (up to {MAX_IMPORT_ROWS} rows, 5 MB)
            <input
              type="file"
              hidden
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Your file is read in your browser. Only the tasks you confirm are
            sent to the server. For Google Sheets, use File → Download → .xlsx
            or .csv.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => download("nutmeg-import-template.csv", TEMPLATE_CSV)}
          >
            Download template
          </Button>
        </div>
      ) : null}

      {step === 2 && parsed && mapping ? (
        <div className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
          <p className="text-sm">
            <strong>{fileName}</strong>: {parsed.rows.length} rows. Match your
            columns to task fields.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((field: ImportField) => (
              <label
                key={field}
                className="grid gap-1 text-xs text-muted-foreground"
              >
                {FIELD_LABELS[field]}
                {field === "title" ? " (required)" : ""}
                <select
                  className={SELECT}
                  value={mapping[field] ?? ""}
                  onChange={(e) =>
                    setMapping({
                      ...mapping,
                      [field]:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                >
                  <option value="">Not in my file</option>
                  {parsed.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button
              disabled={mapping.title === null}
              onClick={() => setStep(3)}
            >
              Continue
            </Button>
          </div>
        </div>
      ) : null}

      {step === 3 && parsed ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
            <label className="grid gap-1 text-xs text-muted-foreground">
              Project
              <select
                className={SELECT}
                value={project?.id ?? ""}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setBoardId(
                    projects.find((p) => p.id === e.target.value)?.boards[0]
                      ?.id ?? "",
                  );
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Board
              <select
                aria-label="Board"
                className={SELECT}
                value={board?.id ?? ""}
                onChange={(e) => setBoardId(e.target.value)}
                disabled={!project || project.boards.length === 0}
              >
                {(project?.boards ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">
              Default assignee
              <select
                className={SELECT}
                value={assigneeId}
                onChange={(e) => setAssigneeId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="pb-2 text-xs text-muted-foreground">
              Rows without a status go to “{project?.statuses[0].name}”.
            </p>
          </div>

          <p className="text-sm">
            <strong>{valid.length}</strong> ready
            {invalid.length ? (
              <>
                , <strong className="text-destructive">{invalid.length}</strong>{" "}
                with problems
              </>
            ) : null}
            {preview.some((r) => r.warnings.length) ? (
              <>, some with warnings</>
            ) : null}
            .
          </p>

          <div className="max-h-96 overflow-auto rounded-xl ring-1 ring-foreground/10">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-muted">
                <tr>
                  <th className="p-2">Row</th>
                  <th className="p-2">Title</th>
                  <th className="p-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 300).map((r) => (
                  <tr key={r.rowNumber} className="border-t align-top">
                    <td className="p-2 tabular-nums text-muted-foreground">
                      {r.rowNumber}
                    </td>
                    <td className="p-2">
                      {r.item?.title ?? (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="p-2">
                      {r.error ? (
                        <span className="text-destructive">{r.error}</span>
                      ) : null}
                      {r.warnings.map((w) => (
                        <div
                          key={w}
                          className="text-amber-600 dark:text-amber-500"
                        >
                          {w}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invalid.length ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={skipBad}
                onChange={(e) => setSkipBad(e.target.checked)}
              />
              Skip rows with problems
            </label>
          ) : null}

          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button
              disabled={valid.length === 0 || (invalid.length > 0 && !skipBad)}
              onClick={() => void run()}
            >
              Import {valid.length} {valid.length === 1 ? "task" : "tasks"}
            </Button>
          </div>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="flex flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
          {running ? (
            <div className="flex items-center gap-2 text-sm">
              <Loader2Icon className="size-4 animate-spin" />
              Importing… {progress} of {valid.length}
            </div>
          ) : result ? (
            <>
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2Icon className="size-5 text-emerald-600" />
                Imported {result.created}{" "}
                {result.created === 1 ? "task" : "tasks"} into {project?.name}
                {board ? ` › ${board.name}` : ""}
              </div>
              {result.failed.rows.length ? (
                <div className="flex flex-col items-start gap-2 text-sm">
                  <p className="text-destructive">
                    {result.failed.rows.length}{" "}
                    {result.failed.rows.length === 1 ? "row was" : "rows were"}{" "}
                    not imported
                    {result.failed.reason ? `: ${result.failed.reason}` : ""}.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      download(
                        "not-imported.csv",
                        failedRowsCsv(
                          result.failed.headers,
                          result.failed.rows,
                        ),
                      )
                    }
                  >
                    Download the rows that failed
                  </Button>
                </div>
              ) : null}
              <div className="flex gap-2">
                <Button asChild>
                  <Link
                    href={`/w/${slug}/p/${project?.id}${board ? `?board=${board.id}` : ""}`}
                  >
                    {board ? "Open board" : "Open project"}
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setStep(1);
                    setParsed(null);
                    setResult(null);
                  }}
                >
                  Import another file
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
