"use client";

import { useRef, useState } from "react";
import {
  DownloadIcon,
  FileIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  Loader2Icon,
  PaperclipIcon,
  PresentationIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { formatBytes, formatDateTime } from "@/lib/format";
import { uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import { deleteAttachmentAction } from "@/server/actions/storage";
import {
  ACCEPTED_FILE_INPUT,
  DOCUMENT_TYPES_LABEL,
  isInlineImageMime,
} from "@/server/storage/limits";
import type { TaskDetail } from "@/server/services/tasks";

type Attachment = TaskDetail["attachments"][number];

function iconFor(item: Attachment) {
  const type = item.contentType;
  if (
    type.includes("spreadsheet") ||
    type.includes("excel") ||
    type === "text/csv"
  ) {
    return FileSpreadsheetIcon;
  }
  if (type.includes("presentation") || type.includes("powerpoint")) {
    return PresentationIcon;
  }
  if (
    type === "application/pdf" ||
    type.includes("word") ||
    type.startsWith("text/") ||
    type.includes("opendocument.text") ||
    type === "application/rtf"
  ) {
    return FileTextIcon;
  }
  return FileIcon;
}

/**
 * The task's files: images pasted into the description or comments, and
 * documents attached here. Documents always download; images open in a tab.
 */
export function TaskAttachments({
  slug,
  taskId,
  attachments,
  currentUserId,
  isAdmin,
  onChanged,
}: {
  slug: string;
  taskId: string;
  attachments: Attachment[];
  currentUserId: string;
  isAdmin: boolean;
  /** Reload the task after files were added or removed. */
  onChanged: () => Promise<void> | void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    setUploading((n) => n + files.length);
    let added = 0;
    // One at a time keeps the quota check honest and the errors readable.
    for (const file of files) {
      const result = await uploadFile(slug, file, taskId);
      if (result) added += 1;
      setUploading((n) => n - 1);
    }
    if (added > 0) {
      await onChanged();
      toast.success(added === 1 ? "File attached" : `${added} files attached`);
    }
  }

  async function remove(item: Attachment) {
    const result = await deleteAttachmentAction({
      slug,
      attachmentId: item.id,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    await onChanged();
    toast.success("File removed");
  }

  return (
    <section
      className={cn(
        "-m-2 flex flex-col gap-3 rounded-xl p-2 transition-colors",
        dragging && "bg-primary/5 ring-2 ring-primary/40",
      )}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(false);
        void addFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="flex items-center gap-2">
        <PaperclipIcon className="size-4 text-muted-foreground" />
        <Label className="text-muted-foreground">Attachments</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={uploading > 0}
          onClick={() => inputRef.current?.click()}
        >
          {uploading > 0 ? (
            <Loader2Icon className="animate-spin" />
          ) : (
            <UploadIcon />
          )}
          {uploading > 0 ? "Uploading…" : "Attach file"}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED_FILE_INPUT}
          className="hidden"
          aria-label="Attach files"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void addFiles(files);
          }}
        />
      </div>

      <ul className="flex flex-col gap-1.5">
        {attachments.length === 0 ? (
          <li className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            Drop files here or use{" "}
            <span className="font-medium">Attach file</span>.
            <span className="mt-1 block text-xs">
              Images, or {DOCUMENT_TYPES_LABEL} files.
            </span>
          </li>
        ) : null}
        {attachments.map((item) => {
          const href = `/api/files/${encodeURIComponent(slug)}/${item.id}`;
          const image = isInlineImageMime(item.contentType);
          const Icon = iconFor(item);
          const canDelete = isAdmin || item.uploadedBy === currentUserId;
          return (
            <li
              key={item.id}
              className="group flex items-center gap-3 rounded-lg bg-muted/50 px-2.5 py-2 text-sm"
            >
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not a static asset
                <img
                  src={href}
                  alt=""
                  loading="lazy"
                  className="size-8 shrink-0 rounded object-cover"
                />
              ) : (
                <Icon className="size-5 shrink-0 text-muted-foreground" />
              )}
              <a
                href={href}
                target={image ? "_blank" : undefined}
                rel="noreferrer"
                // Documents are sent as downloads by the server; the hint
                // helps browsers name the file before the redirect.
                download={image ? undefined : item.filename}
                className="min-w-0 flex-1 truncate hover:underline"
                title={`${item.filename} · ${formatDateTime(item.createdAt)}`}
              >
                {item.filename}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatBytes(item.sizeBytes)}
              </span>
              <Button
                asChild
                variant="ghost"
                size="icon-xs"
                aria-label={`Download ${item.filename}`}
              >
                <a href={href} download={item.filename} rel="noreferrer">
                  <DownloadIcon />
                </a>
              </Button>
              {canDelete ? (
                <ConfirmAction
                  title="Remove this file?"
                  description={
                    image
                      ? `${item.filename} will be deleted. If it appears in the description or a comment, it will disappear there too.`
                      : `${item.filename} will be deleted for everyone.`
                  }
                  confirmLabel="Remove"
                  onConfirm={() => void remove(item)}
                >
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${item.filename}`}
                  >
                    <Trash2Icon />
                  </Button>
                </ConfirmAction>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
