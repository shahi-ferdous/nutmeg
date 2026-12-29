"use client";

import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import StarterKit from "@tiptap/starter-kit";
import {
  BoldIcon,
  CodeIcon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  Redo2Icon,
  StrikethroughIcon,
  Undo2Icon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { imagesFrom } from "@/lib/pasted-images";
import { cn } from "@/lib/utils";
import { EMPTY_DOC, toPlainDoc, type RichTextDoc } from "@/lib/richtext";

export type UploadImage = (file: File) => Promise<string | null>;

function ToolbarButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={cn(active && "bg-accent text-accent-foreground")}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function EditorToolbar({
  editor,
  onPickImage,
  compact = false,
}: {
  editor: Editor;
  onPickImage: () => void;
  /** Comment composer: only the controls people actually reach for. */
  compact?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-border/60 p-1">
      <ToolbarButton
        label="Bold"
        active={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <BoldIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Italic"
        active={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <ItalicIcon />
      </ToolbarButton>
      {!compact ? (
        <ToolbarButton
          label="Strikethrough"
          active={editor.isActive("strike")}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <StrikethroughIcon />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        label="Inline code"
        active={editor.isActive("code")}
        onClick={() => editor.chain().focus().toggleCode().run()}
      >
        <CodeIcon />
      </ToolbarButton>
      {!compact ? (
        <ToolbarButton
          label="Heading"
          active={editor.isActive("heading", { level: 2 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
        >
          <Heading2Icon />
        </ToolbarButton>
      ) : null}
      {!compact ? (
        <ToolbarButton
          label="Subheading"
          active={editor.isActive("heading", { level: 3 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 3 }).run()
          }
        >
          <Heading3Icon />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        label="Bullet list"
        active={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <ListIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Numbered list"
        active={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <ListOrderedIcon />
      </ToolbarButton>
      {!compact ? (
        <ToolbarButton
          label="Quote"
          active={editor.isActive("blockquote")}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        >
          <QuoteIcon />
        </ToolbarButton>
      ) : null}
      <ToolbarButton
        label="Add link"
        active={editor.isActive("link")}
        onClick={() => {
          const previous = editor.getAttributes("link").href as
            string | undefined;
          const url = window.prompt("Link URL", previous ?? "https://");
          if (url === null) return;
          if (url === "") {
            editor.chain().focus().unsetLink().run();
            return;
          }
          editor.chain().focus().setLink({ href: url }).run();
        }}
      >
        <LinkIcon />
      </ToolbarButton>
      <ToolbarButton label="Insert image" onClick={onPickImage}>
        <ImageIcon />
      </ToolbarButton>
      <div
        className={cn("ml-auto flex items-center gap-0.5", compact && "hidden")}
      >
        <ToolbarButton
          label="Undo"
          disabled={!editor.can().undo()}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <Undo2Icon />
        </ToolbarButton>
        <ToolbarButton
          label="Redo"
          disabled={!editor.can().redo()}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <Redo2Icon />
        </ToolbarButton>
      </div>
    </div>
  );
}

export function RichTextEditor({
  value,
  onChange,
  onUploadImage,
  placeholder = "Add a description…",
  className,
  compact = false,
  onSubmit,
  onUploadingChange,
}: {
  value: RichTextDoc | null;
  onChange: (doc: RichTextDoc) => void;
  onUploadImage?: UploadImage;
  placeholder?: string;
  className?: string;
  /** Smaller toolbar and shorter field, for comment composers. */
  compact?: boolean;
  /** Called on ⌘/Ctrl+Enter. */
  onSubmit?: () => void;
  /** Lets a form hold its submit button while a pasted image uploads. */
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<Editor | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadRef = useRef(onUploadImage);
  const submitRef = useRef(onSubmit);
  const uploadingRef = useRef(onUploadingChange);

  useEffect(() => {
    uploadRef.current = onUploadImage;
    submitRef.current = onSubmit;
    uploadingRef.current = onUploadingChange;
  }, [onUploadImage, onSubmit, onUploadingChange]);

  const uploadAndInsert = useCallback(
    async (target: Editor | null, files: File[]) => {
      const images = files.filter((file) => file.type.startsWith("image/"));
      if (images.length === 0 || !target) return;
      if (!uploadRef.current) {
        toast.error("Image uploads are not configured.");
        return;
      }

      setUploading(true);
      uploadingRef.current?.(true);
      try {
        for (const file of images) {
          const url = await uploadRef.current(file);
          // The editor may have been closed while the file was uploading.
          if (url && !target.isDestroyed) {
            target.chain().focus().setImage({ src: url }).run();
          }
        }
      } finally {
        setUploading(false);
        uploadingRef.current?.(false);
      }
    },
    [],
  );

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: { rel: "noopener noreferrer nofollow" },
      }),
      Image.configure({ inline: false }),
      Placeholder.configure({ placeholder }),
    ],
    content: value ?? EMPTY_DOC,
    editorProps: {
      attributes: {
        class: cn(
          "prose-nutmeg px-3 py-2 text-sm outline-none focus:outline-none",
          compact ? "min-h-16" : "min-h-24",
        ),
      },
      handleKeyDown(_view, event) {
        if (
          event.key === "Enter" &&
          (event.metaKey || event.ctrlKey) &&
          submitRef.current
        ) {
          event.preventDefault();
          submitRef.current();
          return true;
        }
        return false;
      },
      handlePaste(_view, event) {
        const files = imagesFrom(event.clipboardData);
        if (files.length > 0) {
          event.preventDefault();
          void uploadAndInsert(editorRef.current, files);
          return true;
        }
        return false;
      },
      handleDrop(_view, event) {
        const files = imagesFrom((event as DragEvent).dataTransfer);
        if (files.length > 0) {
          event.preventDefault();
          void uploadAndInsert(editorRef.current, files);
          return true;
        }
        return false;
      },
    },
    onUpdate({ editor: current }) {
      onChange(toPlainDoc(current.getJSON() as RichTextDoc));
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const current = JSON.stringify(editor.getJSON());
    const incoming = JSON.stringify(value ?? EMPTY_DOC);
    if (current !== incoming) {
      editor.commands.setContent(value ?? EMPTY_DOC, { emitUpdate: false });
    }
  }, [editor, value]);

  if (!editor) {
    return (
      <div className="h-32 animate-pulse rounded-lg bg-muted" aria-hidden />
    );
  }

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-input bg-transparent dark:bg-input/30",
        className,
      )}
    >
      <EditorToolbar
        editor={editor}
        compact={compact}
        onPickImage={() => fileInputRef.current?.click()}
      />
      {uploading ? (
        <p className="border-b border-border/60 px-3 py-1 text-xs text-muted-foreground">
          Uploading image…
        </p>
      ) : null}
      <EditorContent editor={editor} />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) void uploadAndInsert(editor, files);
          event.target.value = "";
        }}
      />
    </div>
  );
}

/** Read-only render of stored Tiptap JSON. Never injects raw HTML. */
export function RichTextViewer({
  value,
  className,
}: {
  value: RichTextDoc | null;
  className?: string;
}) {
  const editor = useEditor({
    immediatelyRender: false,
    editable: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      Link,
      Image,
    ],
    content: value ?? EMPTY_DOC,
    editorProps: {
      attributes: { class: "prose-nutmeg text-sm outline-none" },
    },
  });

  useEffect(() => {
    if (editor)
      editor.commands.setContent(value ?? EMPTY_DOC, {
        emitUpdate: false,
      });
  }, [editor, value]);

  const isEmpty =
    !value?.content ||
    (Array.isArray(value.content) && value.content.length === 0);

  if (isEmpty) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        No description yet.
      </p>
    );
  }

  return <EditorContent editor={editor} className={className} />;
}
