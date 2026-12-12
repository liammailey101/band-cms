"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { isRichTextHref, RICH_TEXT_HINT } from "@/components/rich-text-links";
import { docFromText, linkAddress, textFromDoc } from "../rich-text/rich-text-doc";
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
export function RichTextEditor({ id, name, label, hint, error, defaultValue, describedBy, invalid, autoFocus }: Props) {
  const [enhanced, setEnhanced] = useState(false);
  useEffect(() => setEnhanced(true), []);
  const labelId = `${id}-label`;
  const hintText = [hint?.replace(RICH_TEXT_HINT, "").trim(), enhanced ? EDITOR_HINT : RICH_TEXT_HINT].filter(Boolean).join(" ");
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
        <Enhanced id={id} name={name} labelId={labelId} defaultValue={defaultValue} describedBy={describedBy} invalid={invalid} autoFocus={autoFocus} />
      ) : (
        <Textarea id={id} name={name} rows={8} defaultValue={defaultValue} aria-describedby={describedBy} aria-invalid={invalid || undefined} />
      )}
    </>
  );
}

function Enhanced({ id, name, labelId, defaultValue, describedBy, invalid, autoFocus }: Omit<Props, "label" | "hint" | "error"> & { labelId: string }) {
  const [text, setText] = useState(defaultValue);
  const [linking, setLinking] = useState(false);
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
        link: {
          openOnClick: false,
          autolink: false,
          linkOnPaste: true,
          isAllowedUri: (url) => isRichTextHref(url),
          // Links in rich text open in the same tab on the Site, so in the editor too.
          HTMLAttributes: { target: null, rel: null },
        },
      }),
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

  return (
    <div className="grid">
      <input type="hidden" name={name} value={text} />
      {editor ? <Toolbar editor={editor} editorId={id} onLink={() => setLinking(true)} /> : <div className="h-11 rounded-t-lg border border-input" />}
      {editor && linking ? <LinkForm editor={editor} onDone={() => setLinking(false)} /> : null}
      <EditorContent editor={editor} />
    </div>
  );
}

type Tool = { key: string; label: string; shortcut: string; active: boolean; run: () => void };

/** One tab stop; the arrow keys move between its buttons (as in any toolbar). */
function Toolbar({ editor, editorId, onLink }: { editor: Editor; editorId: string; onLink: () => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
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
    { key: "bold", label: "Bold", shortcut: `${SHORTCUT}+B`, active: state.bold, run: () => editor.chain().focus().toggleBold().run() },
    { key: "italic", label: "Italic", shortcut: `${SHORTCUT}+I`, active: state.italic, run: () => editor.chain().focus().toggleItalic().run() },
    { key: "heading", label: "Heading", shortcut: `${SHORTCUT}+Alt+2`, active: state.heading, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { key: "subheading", label: "Subheading", shortcut: `${SHORTCUT}+Alt+3`, active: state.subheading, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { key: "bulletList", label: "Bulleted list", shortcut: `${SHORTCUT}+Shift+8`, active: state.bulletList, run: () => editor.chain().focus().toggleBulletList().run() },
    { key: "orderedList", label: "Numbered list", shortcut: `${SHORTCUT}+Shift+7`, active: state.orderedList, run: () => editor.chain().focus().toggleOrderedList().run() },
    { key: "quote", label: "Quote", shortcut: `${SHORTCUT}+Shift+B`, active: state.quote, run: () => editor.chain().focus().toggleBlockquote().run() },
    { key: "link", label: "Link", shortcut: `${SHORTCUT}+K`, active: state.link, run: onLink },
    { key: "undo", label: "Undo", shortcut: `${SHORTCUT}+Z`, active: false, run: () => editor.chain().focus().undo().run() },
    { key: "redo", label: "Redo", shortcut: `${SHORTCUT}+Shift+Z`, active: false, run: () => editor.chain().focus().redo().run() },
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
    <div ref={bar} role="toolbar" aria-label="Formatting" aria-controls={editorId} onKeyDown={keys} className="flex flex-wrap gap-1 rounded-t-lg border border-input bg-muted/40 p-1">
      {tools.map((tool, i) => (
        <Button
          key={tool.key}
          type="button"
          size="sm"
          variant={tool.active ? "secondary" : "ghost"}
          tabIndex={i === current ? 0 : -1}
          aria-pressed={tool.key === "undo" || tool.key === "redo" ? undefined : tool.active}
          aria-disabled={(tool.key === "undo" && !state.canUndo) || (tool.key === "redo" && !state.canRedo) || undefined}
          aria-keyshortcuts={tool.shortcut}
          title={`${tool.label} (${tool.shortcut.replace("Control", "Ctrl").replace("Meta", "⌘")})`}
          onFocus={() => setCurrent(i)}
          // Keep the editor's selection: the button acts on it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={tool.run}
        >
          {tool.label}
        </Button>
      ))}
    </div>
  );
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
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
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
