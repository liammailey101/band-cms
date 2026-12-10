"use client";

import { useRef, type DragEvent, type ReactNode } from "react";

/**
 * The Page builder's list of Components, put in order by dragging a card's
 * handle (issue #60). Dropping posts the card's new place to its move action,
 * like its Move up and Move down buttons (which stay, in More actions, for
 * keyboard users: WCAG 2.1.1 and 2.5.7). Each card is an `li` with
 * `data-move` set to its move action; its handle carries `data-drag-handle`.
 */
export function SortableComponents({ children, className }: { children: ReactNode; className?: string }) {
  const list = useRef<HTMLOListElement>(null);
  const dragged = useRef<HTMLLIElement | null>(null);
  /** Where the dragged card started, to put it back when the drag is abandoned. */
  const start = useRef<{ index: number; next: Node | null }>({ index: -1, next: null });

  const cards = () => Array.from(list.current?.children ?? []).filter((el): el is HTMLLIElement => el instanceof HTMLLIElement && Boolean(el.dataset.move));
  const cardOf = (target: EventTarget | null) => {
    const li = (target as HTMLElement | null)?.closest("li");
    return li && li.parentElement === list.current ? li : null;
  };

  return (
    <ol
      ref={list}
      className={className}
      onMouseDown={(event) => {
        // Only the handle starts a drag, so text in the card can still be selected.
        const card = cardOf(event.target);
        if (card) card.draggable = Boolean((event.target as HTMLElement).closest("[data-drag-handle]"));
      }}
      onDragStart={(event: DragEvent<HTMLOListElement>) => {
        const card = cardOf(event.target);
        if (!card?.draggable) return;
        event.stopPropagation();
        dragged.current = card;
        start.current = { index: cards().indexOf(card), next: card.nextSibling };
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", card.id);
        card.dataset.dragging = "true";
      }}
      onDragOver={(event) => {
        const card = cardOf(event.target);
        if (!dragged.current || !card) return;
        event.preventDefault();
        event.stopPropagation();
        if (card === dragged.current) return;
        const all = cards();
        const before = all.indexOf(card) < all.indexOf(dragged.current);
        card.parentElement?.insertBefore(dragged.current, before ? card : card.nextSibling);
      }}
      onDrop={(event) => {
        const card = dragged.current;
        if (!card) return;
        event.preventDefault();
        event.stopPropagation();
        dragged.current = null;
        delete card.dataset.dragging;
        const index = cards().indexOf(card);
        if (index === start.current.index) return;
        const form = document.createElement("form");
        form.method = "post";
        form.action = card.dataset.move!;
        const position = document.createElement("input");
        position.type = "hidden";
        position.name = "position";
        position.value = String(index);
        form.append(position);
        document.body.append(form);
        form.submit();
      }}
      onDragEnd={() => {
        // Dropped outside the list: back where it was.
        const card = dragged.current;
        if (!card) return;
        delete card.dataset.dragging;
        list.current?.insertBefore(card, start.current.next);
        dragged.current = null;
      }}
    >
      {children}
    </ol>
  );
}
