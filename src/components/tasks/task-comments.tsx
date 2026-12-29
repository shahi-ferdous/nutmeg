"use client";

import { formatDistanceToNow } from "date-fns";
import {
  MessageSquareIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  RichTextEditor,
  RichTextViewer,
} from "@/components/editor/rich-text-editor";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ConfirmAction } from "@/components/ui-ext/confirm-action";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { initialsOf } from "@/lib/format";
import { isEmptyDoc, type RichTextDoc } from "@/lib/richtext";
import { uploadImageFile } from "@/lib/upload";
import {
  addCommentAction,
  deleteCommentAction,
  listCommentsAction,
  updateCommentAction,
} from "@/server/actions/comments";
import type { CommentView } from "@/server/services/comments";

/** How often an open task refreshes its conversation. */
const POLL_MS = 15_000;

export function TaskComments({
  slug,
  taskId,
  currentUserId,
  isAdmin,
  onAttachmentsChanged,
}: {
  slug: string;
  taskId: string;
  currentUserId: string;
  isAdmin: boolean;
  /** Called after a screenshot is uploaded, so the panel can refresh its file list. */
  onAttachmentsChanged?: () => void;
}) {
  const [comments, setComments] = useState<CommentView[] | null>(null);
  // A half-written comment survives closing the panel or reloading the page.
  const draftKey = `nutmeg:comment-draft:${taskId}`;
  const [draft, setDraftState] = useState<RichTextDoc | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(draftKey);
      return raw ? (JSON.parse(raw) as RichTextDoc) : null;
    } catch {
      return null;
    }
  });
  const setDraft = useCallback(
    (doc: RichTextDoc | null) => {
      setDraftState(doc);
      try {
        if (doc && !isEmptyDoc(doc)) {
          window.localStorage.setItem(draftKey, JSON.stringify(doc));
        } else {
          window.localStorage.removeItem(draftKey);
        }
      } catch {
        // Storage full or disabled: the draft just isn't kept.
      }
    },
    [draftKey],
  );
  const [posting, setPosting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<RichTextDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const refresh = useCallback(async () => {
    const result = await listCommentsAction({ slug, taskId });
    if (result.ok) setComments(result.data);
  }, [slug, taskId]);

  // Load, then keep the conversation fresh while the panel is open: on a timer
  // (only while the tab is visible) and whenever the tab regains focus.
  useEffect(() => {
    let cancelled = false;
    void listCommentsAction({ slug, taskId }).then((result) => {
      if (!cancelled && result.ok) setComments(result.data);
    });
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [slug, taskId, refresh]);

  // Scroll to the newest comment when one arrives (not on the first load).
  useEffect(() => {
    const count = comments?.length ?? 0;
    if (lastCount.current > 0 && count > lastCount.current) {
      bottomRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
    lastCount.current = count;
  }, [comments]);

  const upload = useCallback(
    async (file: File) => {
      const url = await uploadImageFile(slug, file, taskId);
      if (url) onAttachmentsChanged?.();
      return url;
    },
    [slug, taskId, onAttachmentsChanged],
  );

  async function post() {
    if (posting || !draft || isEmptyDoc(draft)) return;
    setPosting(true);
    const result = await addCommentAction({ slug, taskId, body: draft });
    setPosting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setComments((current) => [...(current ?? []), result.data]);
    setDraft(null);
  }

  async function saveEdit(commentId: string) {
    if (saving || !editDraft || isEmptyDoc(editDraft)) return;
    setSaving(true);
    const result = await updateCommentAction({
      slug,
      commentId,
      body: editDraft,
    });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setComments((current) =>
      (current ?? []).map((item) =>
        item.id === commentId ? result.data : item,
      ),
    );
    setEditingId(null);
    setEditDraft(null);
  }

  async function remove(commentId: string) {
    const previous = comments;
    setComments((current) =>
      (current ?? []).filter((item) => item.id !== commentId),
    );
    const result = await deleteCommentAction({ slug, commentId });
    if (!result.ok) {
      setComments(previous);
      toast.error(result.error);
    }
  }

  const canPost = draft !== null && !isEmptyDoc(draft);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <MessageSquareIcon className="size-4 text-muted-foreground" />
        <Label className="text-muted-foreground">
          Comments
          {comments && comments.length > 0 ? ` (${comments.length})` : ""}
        </Label>
      </div>

      {comments === null ? (
        <div className="h-12 animate-pulse rounded-lg bg-muted" aria-hidden />
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No comments yet. Start the conversation.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {comments.map((comment) => {
            const mine = comment.author.id === currentUserId;
            const editing = editingId === comment.id;
            return (
              <li key={comment.id} className="group flex gap-3">
                <Avatar className="mt-0.5 size-7 shrink-0">
                  {comment.author.image ? (
                    <AvatarImage src={comment.author.image} alt="" />
                  ) : null}
                  <AvatarFallback className="text-[10px]">
                    {initialsOf(comment.author.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="truncate font-medium">
                      {comment.author.name}
                    </span>
                    <time
                      className="shrink-0 text-xs text-muted-foreground"
                      dateTime={new Date(comment.createdAt).toISOString()}
                      title={new Date(comment.createdAt).toLocaleString()}
                    >
                      {formatDistanceToNow(new Date(comment.createdAt), {
                        addSuffix: true,
                      })}
                    </time>
                    {comment.editedAt ? (
                      <span className="text-xs text-muted-foreground">
                        (edited)
                      </span>
                    ) : null}
                    {mine || isAdmin ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="ml-auto opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                            aria-label="Comment actions"
                          >
                            <MoreHorizontalIcon />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {mine ? (
                            <DropdownMenuItem
                              onSelect={() => {
                                setEditingId(comment.id);
                                setEditDraft(comment.body);
                              }}
                            >
                              <PencilIcon />
                              Edit
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => setConfirmDeleteId(comment.id)}
                          >
                            <Trash2Icon />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : null}
                  </div>

                  {editing ? (
                    <div className="mt-1.5 flex flex-col gap-2">
                      <RichTextEditor
                        compact
                        value={editDraft}
                        onChange={setEditDraft}
                        onUploadImage={upload}
                        onSubmit={() => void saveEdit(comment.id)}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          disabled={
                            saving || !editDraft || isEmptyDoc(editDraft)
                          }
                          onClick={() => void saveEdit(comment.id)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <RichTextViewer value={comment.body} className="mt-0.5" />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div ref={bottomRef} />

      <div className="flex flex-col gap-2">
        <RichTextEditor
          compact
          value={draft}
          onChange={setDraft}
          onUploadImage={upload}
          onSubmit={() => void post()}
          placeholder="Write a comment… paste screenshots right in."
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Paste or drop screenshots. ⌘/Ctrl + Enter to send.
          </p>
          <Button
            size="sm"
            disabled={!canPost || posting}
            onClick={() => void post()}
          >
            <SendIcon />
            {posting ? "Posting…" : "Comment"}
          </Button>
        </div>
      </div>
      <ConfirmAction
        open={confirmDeleteId !== null}
        onOpenChange={(open) => !open && setConfirmDeleteId(null)}
        title="Delete this comment?"
        description="It's removed for everyone in the workspace."
        onConfirm={() => {
          if (confirmDeleteId) void remove(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />
    </section>
  );
}
