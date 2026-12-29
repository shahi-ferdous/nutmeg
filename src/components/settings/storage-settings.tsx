"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ExternalLinkIcon,
  HardDriveIcon,
  ImageIcon,
  RefreshCwIcon,
  Trash2Icon,
  WandSparklesIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBytes } from "@/lib/format";
import { STORAGE_WARN_PERCENT } from "@/server/storage/limits";
import {
  bulkDeleteAttachmentsAction,
  createDownloadUrlAction,
  deleteAttachmentAction,
  listOrphansAction,
  reclaimReservationsAction,
  reconcileBucketAction,
  reconcileStorageAction,
} from "@/server/actions/storage";

export type StorageFile = {
  id: string;
  filename: string;
  extension: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  status: string;
  createdAt: string;
  projectName: string | null;
  taskTitle: string | null;
  uploaderName: string | null;
};

export function StorageSettings({
  slug,
  usedBytes,
  reservedBytes,
  limitBytes,
  fileCount,
  files,
}: {
  slug: string;
  usedBytes: number;
  reservedBytes: number;
  limitBytes: number;
  fileCount: number;
  files: StorageFile[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);
  const [orphanIds, setOrphanIds] = useState<string[] | null>(null);
  const [preview, setPreview] = useState<StorageFile | null>(null);

  const percent =
    limitBytes > 0 ? Math.min((usedBytes / limitBytes) * 100, 100) : 0;
  const atLimit = usedBytes >= limitBytes;
  const nearLimit = !atLimit && percent >= STORAGE_WARN_PERCENT;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return files;
    return files.filter(
      (file) =>
        file.filename.toLowerCase().includes(term) ||
        (file.projectName ?? "").toLowerCase().includes(term) ||
        (file.taskTitle ?? "").toLowerCase().includes(term),
    );
  }, [files, search]);

  function fileUrl(id: string) {
    return `/api/files/${encodeURIComponent(slug)}/${id}`;
  }

  async function removeOne(attachmentId: string) {
    const result = await deleteAttachmentAction({ slug, attachmentId });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("File deleted");
    router.refresh();
  }

  async function openOriginal(file: StorageFile) {
    const result = await createDownloadUrlAction({
      slug,
      attachmentId: file.id,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    window.open(result.data.url, "_blank", "noopener,noreferrer");
  }

  async function scanOrphans() {
    setPending(true);
    const result = await listOrphansAction({ slug });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setOrphanIds(result.data.map((item) => item.id));
    toast.success(
      result.data.length === 0
        ? "No unused files found"
        : `${result.data.length} unused file(s) found`,
    );
  }

  async function deleteOrphans() {
    if (!orphanIds || orphanIds.length === 0) return;
    setPending(true);
    const result = await bulkDeleteAttachmentsAction({
      slug,
      attachmentIds: orphanIds,
    });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setOrphanIds([]);
    toast.success(`Freed ${result.data.deleted} file(s)`);
    router.refresh();
  }

  async function reconcile() {
    setPending(true);
    const result = await reconcileStorageAction({ slug });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Storage usage recalculated");
    router.refresh();
  }

  async function reclaim() {
    setPending(true);
    const result = await reclaimReservationsAction({ slug });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success(
      result.data.releasedCount === 0
        ? "No abandoned uploads to reclaim"
        : `Released ${formatBytes(result.data.releasedBytes)} from ${result.data.releasedCount} abandoned upload(s)`,
    );
    router.refresh();
  }

  async function compareBucket() {
    setPending(true);
    const result = await reconcileBucketAction({ slug });
    setPending(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    const { scannedObjects, missingFromBucket, orphanedInBucket } = result.data;
    if (missingFromBucket.length === 0 && orphanedInBucket.length === 0) {
      toast.success(`In sync with storage (${scannedObjects} objects checked)`);
      return;
    }
    toast.warning(
      `${missingFromBucket.length} record(s) missing in storage, ${orphanedInBucket.length} object(s) without a record.`,
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 font-medium">
              <HardDriveIcon className="size-4 text-muted-foreground" />
              Storage
            </h2>
            <p className="text-sm text-muted-foreground">
              You&apos;re using {formatBytes(usedBytes)} of your{" "}
              {formatBytes(limitBytes)} workspace storage.
            </p>
            <p className="text-xs text-muted-foreground">
              {fileCount} file{fileCount === 1 ? "" : "s"}
              {reservedBytes > 0
                ? ` · ${formatBytes(reservedBytes)} reserved by uploads in progress`
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => void scanOrphans()}
            >
              <WandSparklesIcon />
              Find unused files
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => void reclaim()}
            >
              Reclaim abandoned
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => void reconcile()}
            >
              <RefreshCwIcon />
              Recalculate
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => void compareBucket()}
            >
              Compare with storage
            </Button>
          </div>
        </div>

        <Progress value={percent} />

        {atLimit ? (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            Your workspace has reached its storage limit. Delete unused files or
            upgrade your plan to upload more.
          </p>
        ) : nearLimit ? (
          <p className="flex items-start gap-2 text-sm text-amber-600 dark:text-amber-500">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            Your workspace is almost out of storage.
          </p>
        ) : null}

        {orphanIds !== null ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3">
            <p className="text-sm">
              {orphanIds.length === 0
                ? "No unused files — everything is referenced by a task."
                : `${orphanIds.length} file(s) are not referenced by any task.`}
            </p>
            {orphanIds.length > 0 ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" size="sm" disabled={pending}>
                    <Trash2Icon />
                    Delete {orphanIds.length} file(s)
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete unused files?</AlertDialogTitle>
                    <AlertDialogDescription>
                      These files are not referenced by any live task, or belong
                      to an upload that never completed. Deleting removes them
                      from storage permanently.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void deleteOrphans()}>
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name, project or task…"
          className="max-w-sm"
        />
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-14" />
                <TableHead>File</TableHead>
                <TableHead className="w-40">Project</TableHead>
                <TableHead className="w-40">Task</TableHead>
                <TableHead className="w-24">Size</TableHead>
                <TableHead className="w-32" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="h-24 text-center text-muted-foreground"
                  >
                    No files yet.
                  </TableCell>
                </TableRow>
              ) : null}
              {filtered.map((file) => (
                <TableRow key={file.id}>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => setPreview(file)}
                      className="flex size-10 items-center justify-center overflow-hidden rounded-md bg-muted"
                      aria-label={`Preview ${file.filename}`}
                    >
                      {file.status === "ready" ? (
                        // Same-origin path; the route redirects to a presigned URL.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={fileUrl(file.id)}
                          alt=""
                          loading="lazy"
                          className="size-10 object-cover"
                        />
                      ) : (
                        <ImageIcon className="size-4 text-muted-foreground" />
                      )}
                    </button>
                  </TableCell>
                  <TableCell className="max-w-0">
                    <p className="truncate font-medium">{file.filename}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {file.uploaderName ?? "Unknown"} ·{" "}
                      {new Date(file.createdAt).toLocaleDateString()}
                      {file.width && file.height
                        ? ` · ${file.width}×${file.height}`
                        : ""}
                    </p>
                  </TableCell>
                  <TableCell className="truncate text-sm text-muted-foreground">
                    {file.projectName ?? "—"}
                  </TableCell>
                  <TableCell className="truncate text-sm text-muted-foreground">
                    {file.taskTitle ?? "—"}
                  </TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {formatBytes(file.sizeBytes)}
                    {file.status !== "ready" ? (
                      <Badge variant="outline" className="ml-2 text-[10px]">
                        {file.status}
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Open ${file.filename}`}
                      onClick={() => void openOriginal(file)}
                    >
                      <ExternalLinkIcon />
                    </Button>
                    <ConfirmAction
                      title={`Delete ${file.filename}?`}
                      description="The file is removed from storage. Wherever it appears in a task or comment it will show as a broken image. This can't be undone."
                      onConfirm={() => void removeOne(file.id)}
                    >
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${file.filename}`}
                      >
                        <Trash2Icon />
                      </Button>
                    </ConfirmAction>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogTitle className="truncate">{preview?.filename}</DialogTitle>
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={fileUrl(preview.id)}
              alt={preview.filename}
              className="max-h-[70vh] w-full rounded-lg object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
