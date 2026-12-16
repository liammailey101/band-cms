"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  BoldIcon,
  Heading2Icon,
  Heading3Icon,
  ImagePlusIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  QuoteIcon,
  Redo2Icon,
  Undo2Icon,
  type LucideIcon,
} from "lucide-react";
import StarterKit from "@tiptap/starter-kit";
import Blockquote from "@tiptap/extension-blockquote";
import { ListItem } from "@tiptap/extension-list";
import { isRichTextHref, RICH_TEXT_HINT } from "@/components/rich-text-links";
import type { MediaBrowsePage, MediaSummary } from "../media-summary";
import { docFromText, linkAddress, textFromDoc } from "../rich-text/rich-text-doc";
import { MediaBrowser } from "./media-browser";
import { RichTextPhoto } from "./rich-text-photo";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

type Props = {
  /** The id of what is typed in (the editor, or the plain box before the page's script runs): the error summary links to it. */
  id: string;
  /** The form field the text is sent as, in the stored rich text format. */
  name: string;
  label: string;
  /** The field's own hint; how to write rich text is said after it. */
  hint?: string;
  /** The message above the field, if the last save found a problem with it. */
  error?: ReactNode;
  defaultValue: string;
  describedBy?: string;
  invalid?: boolean;
  autoFocus?: boolean;
  /** The media browser's routes, for Insert photo: no photos without them. */
  browse?: string;
  upload?: string;
};

/** How to write rich text with the editor, said after a field's own hint. */
export const EDITOR_HINT = "Use the toolbar for bold, italic, headings, lists, quotes and links (Ctrl+K adds a link). Enter starts a new paragraph, Shift+Enter a new line.";

const SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "Meta" : "Control";

/**
 * Rich text with a toolbar: bold, italic, headings, lists, quotes and links; no fonts or colours (the
 * Theme decides). What it holds is sent as the same text a plain box would send, so it is checked and
 * stored as before. Pasted text keeps those and loses everything else. Until the page's script runs
 * (and wherever it doesn't), a plain box takes the text as written by hand.
 */
export function RichTextEditor({ id, name, label, hint, error, defaultValue, describedBy, invalid, autoFocus, browse, upload }: Props) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const labelId = `${id}-label`;
  const howTo = enhanced ? `${EDITOR_HINT}${browse ? " Insert photo adds photos from the media library." : ""}` : RICH_TEXT_HINT;
  const hintText = [hint?.replace(RICH_TEXT_HINT, "").trim(), howTo].filter(Boolean).join(" ");
  return (
    <>
      <Label id={labelId} htmlFor={enhanced ? undefined : id}>
        {label}
      </Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hintText}
      </p>
      {error}
      {enhanced ? (
        <Enhanced
          id={id}
          name={name}
          labelId={labelId}
          defaultValue={defaultValue}
          describedBy={describedBy}
          invalid={invalid}
          autoFocus={autoFocus}
          browse={browse}
          upload={upload}
        />
      ) : (
        <Textarea id={id} name={name} rows={8} defaultValue={defaultValue} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
      )}
    </>
  );
}

function Enhanced({ id, name, labelId, defaultValue, describedBy, invalid, autoFocus, browse, upload }: Omit<Props, "label" | "hint" | "error"> & { labelId: string }) {
  const [text, setText] = useState(defaultValue);
  const [linking, setLinking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const editor = useEditor({
    immediatelyRender: false,
    // Only what stored rich text can hold: anything else pasted in is dropped (its words kept).
    extensions: [
      StarterKit.configure({
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        underline: false,
        trailingNode: false,
        // Lists and quotes hold only what stored rich text can: see below.
        blockquote: false,
        listItem: false,
        // Photos come from the media library, never pasted in from elsewhere (RichTextPhoto).
        link: {
          openOnClick: false,
          autolink: false,
          linkOnPaste: true,
          isAllowedUri: (url) => isRichTextHref(url),
          // Links in rich text open in the same tab on the Site, so in the editor too.
          HTMLAttributes: { target: null, rel: null },
        },
      }),
      // A quote holds paragraphs, and a list item one paragraph: no lists or photos inside either.
      Blockquote.extend({ content: "paragraph+" }),
      ListItem.extend({ content: "paragraph" }),
      RichTextPhoto,
    ],
    content: docFromText(defaultValue),
    autofocus: autoFocus ? "start" : false,
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": labelId,
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        ...(invalid ? { "aria-invalid": "true" } : {}),
        class:
          "rich-text-editor min-h-48 rounded-b-lg border border-t-0 border-input bg-card px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm",
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
          event.preventDefault();
          setLinking(true);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => setText(textFromDoc(editor.getJSON())),
  });

  // Photos already in the text show their previews once the media library says what they are.
  useEffect(() => {
    if (!editor || !browse) return;
    const ids = new Set<string>();
    editor.state.doc.descendants((node) => {
      if (node.type.name === "mediaImage" && node.attrs.media && !node.attrs.src) ids.add(node.attrs.media as string);
    });
    if (ids.size === 0) return;
    const controller = new AbortController();
    void previewsOf(browse, [...ids], controller.signal).then((found) => {
      if (controller.signal.aborted || editor.isDestroyed || found.size === 0) return;
      const tr = editor.state.tr.setMeta("addToHistory", false);
      editor.state.doc.descendants((node, pos) => {
        const item = node.type.name === "mediaImage" ? found.get(node.attrs.media as string) : undefined;
        if (item) tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: item.preview ?? item.thumbnail, alt: item.altText ?? "" });
      });
      editor.view.dispatch(tr);
    });
    return () => controller.abort();
  }, [editor, browse]);

  /** Photos go after the block the cursor is in (never in place of what is selected), in the order picked. */
  function insertPhotos(items: MediaSummary[]) {
    if (!editor) return;
    const { $to } = editor.state.selection;
    const after = $to.depth > 0 ? $to.after(1) : $to.pos;
    editor
      .chain()
      .focus()
      .insertContentAt(after, items.map((item) => ({ type: "mediaImage", attrs: { media: item.id, src: item.preview ?? item.thumbnail, alt: item.altText ?? "" } })))
      .run();
  }

  return (
    <div className="grid">
      <input type="hidden" name={name} value={text} />
      {editor ? (
        <Toolbar editor={editor} editorId={id} onLink={() => setLinking(true)} onPhoto={browse ? () => setChoosing(true) : undefined} />
      ) : (
        <div className="h-11 rounded-t-lg border border-input" />
      )}
      {editor && choosing && browse ? (
        <MediaBrowser
          browse={browse}
          upload={upload}
          accept="image"
          multiple
          onChoose={insertPhotos}
          onClose={() => {
            setChoosing(false);
            editor.commands.focus();
          }}
        />
      ) : null}
      {editor && linking ? <LinkForm editor={editor} onDone={() => setLinking(false)} /> : null}
      <EditorContent editor={editor} />
    </div>
  );
}

type Tool = { key: string; label: string; icon: LucideIcon; shortcut: string; active: boolean; run: () => void };

/**
 * One row of icon buttons, kept in view at the top of the editor while a long text scrolls. One tab stop;
 * the arrow keys move between its buttons (as in any toolbar). Each button is named by its words, which a
 * tooltip shows on hover or focus with its shortcut; Escape hides the tooltip (WCAG 1.4.13).
 */
function Toolbar({ editor, editorId, onLink, onPhoto }: { editor: Editor; editorId: string; onLink: () => void; onPhoto?: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const [tipsHidden, setTipsHidden] = useState(false);
  // Escape anywhere hides a tooltip shown by hover or focus (WCAG 1.4.13), leaving Escape to whatever else uses it.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setTipsHidden(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      quote: editor.isActive("blockquote"),
      heading: editor.isActive("heading", { level: 2 }),
      subheading: editor.isActive("heading", { level: 3 }),
      link: editor.isActive("link"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });
  const tools: Tool[] = [
    { key: "bold", label: "Bold", icon: BoldIcon, shortcut: `${SHORTCUT}+B`, active: state.bold, run: () => editor.chain().focus().toggleBold().run() },
    { key: "italic", label: "Italic", icon: ItalicIcon, shortcut: `${SHORTCUT}+I`, active: state.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { key: "heading", label: "Heading", icon: Heading2Icon, shortcut: `${SHORTCUT}+Alt+2`, active: state.heading, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { key: "subheading", label: "Subheading", icon: Heading3Icon, shortcut: `${SHORTCUT}+Alt+3`, active: state.subheading, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { key: "bulletList", label: "Bulleted list", icon: ListIcon, shortcut: `${SHORTCUT}+Shift+8`, active: state.bulletList, run: () => editor.chain().focus().toggleBulletList().run() },
    { key: "orderedList", label: "Numbered list", icon: ListOrderedIcon, shortcut: `${SHORTCUT}+Shift+7`, active: state.orderedList, run: () => editor.chain().focus().toggleOrderedList().run() },
    { key: "quote", label: "Quote", icon: QuoteIcon, shortcut: `${SHORTCUT}+Shift+B`, active: state.quote, run: () => editor.chain().focus().toggleBlockquote().run() },
    { key: "link", label: "Link", icon: LinkIcon, shortcut: `${SHORTCUT}+K`, active: state.link, run: onLink },
    ...(onPhoto ? [{ key: "photo", label: "Insert photo", icon: ImagePlusIcon, shortcut: "", active: false, run: onPhoto }] : []),
    { key: "undo", label: "Undo", icon: Undo2Icon, shortcut: `${SHORTCUT}+Z`, active: false, run: () => editor.chain().focus().undo().run() },
    { key: "redo", label: "Redo", icon: Redo2Icon, shortcut: `${SHORTCUT}+Shift+Z`, active: false, run: () => editor.chain().focus().redo().run() },
  ];

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tools.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + tools.length) % tools.length;
    setCurrent(next);
    bar.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  }

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Formatting"
      aria-controls={editorId}
      onKeyDown={keys}
      onPointerEnter={() => setTipsHidden(false)}
      onFocus={() => setTipsHidden(false)}
      data-tips-hidden={tipsHidden || undefined}
      className="group/toolbar sticky top-[var(--admin-header-height,57px)] z-10 flex flex-wrap gap-0.5 rounded-t-lg border border-input bg-muted p-1"
    >
      {tools.map((tool, i) => (
        <Button
          key={tool.key}
          type="button"
          size="icon"
          variant={tool.active ? "secondary" : "ghost"}
          className="group/tool relative size-9"
          tabIndex={i === current ? 0 : -1}
          aria-pressed={["undo", "redo", "photo"].includes(tool.key) ? undefined : tool.active}
          aria-disabled={(tool.key === "undo" && !state.canUndo) || (tool.key === "redo" && !state.canRedo) || undefined}
          aria-keyshortcuts={tool.shortcut || undefined}
          onFocus={() => setCurrent(i)}
          // Keep the editor's selection: the button acts on it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const unavailable = (tool.key === "undo" && !state.canUndo) || (tool.key === "redo" && !state.canRedo);
            if (!unavailable) tool.run();
          }}
        >
          <tool.icon aria-hidden="true" className="size-4" />
          <span className="sr-only">{tool.label}</span>
          <span
            aria-hidden="true"
            className={`absolute top-full ${i < tools.length / 2 ? "left-0" : "right-0"} z-20 mt-1.5 hidden rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-nowrap text-background shadow-popover group-hover/tool:block group-focus-visible/tool:block group-data-[tips-hidden]/toolbar:!hidden`}
          >
            {tool.shortcut ? `${tool.label} (${shortcutWords(tool.shortcut)})` : tool.label}
          </span>
        </Button>
      ))}
    </div>
  );
}

/** A shortcut as the keyboard shows it: Ctrl+B, or ⌘+B on a Mac. */
function shortcutWords(shortcut: string) {
  return shortcut.replace("Control", "Ctrl").replace("Meta", "⌘");
}

/** Choose where the selected words link to, or take their link off. Focus goes back to the text when done. */
function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const id = useId();
  const existing = editor.getAttributes("link").href as string | undefined;
  const [address, setAddress] = useState(existing ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const empty = editor.state.selection.empty && !existing;
  useEffect(() => box.current?.focus(), []);

  function close() {
    onDone();
    editor.commands.focus();
  }
  function apply() {
    const href = linkAddress(address);
    if (!href) {
      setProblem("Enter a web address such as https://example.com, an email address, or a place on the Site such as /tour.");
      box.current?.focus();
      return;
    }
    if (empty) editor.chain().focus().insertContent({ type: "text", text: address.trim(), marks: [{ type: "link", attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    onDone();
  }

  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      className="grid gap-2 border border-t-0 border-input bg-muted/20 p-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <Label id={`${id}-label`} htmlFor={`${id}-address`}>
        Link address
      </Label>
      {empty ? (
        <p className="text-sm text-muted-foreground" id={`${id}-note`}>
          Select the words to link first: with nothing selected, the address itself becomes the link.
        </p>
      ) : null}
      {problem ? (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
          {problem}
        </p>
      ) : null}
      <Input
        ref={box}
        id={`${id}-address`}
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // Enter applies the link, and never sends the form around it.
          event.preventDefault();
          apply();
        }}
        autoComplete="off"
        aria-invalid={problem ? true : undefined}
        aria-describedby={[problem ? `${id}-error` : "", empty ? `${id}-note` : ""].filter(Boolean).join(" ") || undefined}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={apply}>
          Apply link
        </Button>
        {existing ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              onDone();
            }}
          >
            Remove link
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** The library's summaries of photos already in the text, by id (none if the library can't be reached: they show as "Photo"). */
async function previewsOf(browse: string, ids: string[], signal: AbortSignal): Promise<Map<string, MediaSummary>> {
  try {
    const response = await fetch(`${browse}?${new URLSearchParams({ type: "image", ids: ids.join(",") })}`, { signal, headers: { accept: "application/json" } });
    if (!response.ok || !response.headers.get("content-type")?.includes("json")) return new Map();
    return new Map(((await response.json()) as MediaBrowsePage).items.map((item) => [item.id, item]));
  } catch {
    return new Map();
  }
}
