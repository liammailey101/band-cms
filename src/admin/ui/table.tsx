"use client"

import * as React from "react"
import { cn } from "@/admin/ui/utils"

/*
 * A table marked data-cards shows its rows as stacked cards on phones (admin.css). Changing a table's
 * display drops its table semantics in some browsers (Safari), so its parts then carry their roles
 * explicitly, keeping each cell tied to its column header for screen readers.
 */
const CardsTable = React.createContext(false)
const useCardRole = (role: string) => (React.useContext(CardsTable) ? role : undefined)

function Table({ className, ...props }: React.ComponentProps<"table"> & { "data-cards"?: string }) {
  const cards = props["data-cards"] !== undefined
  // A table wider than the screen scrolls sideways in its box: the box is then a named, focusable
  // region, so keyboard users can scroll it too (WCAG 2.1.1; axe's scrollable-region-focusable).
  const box = React.useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = React.useState(false)
  React.useEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => setScrolls(element.scrollWidth > element.clientWidth + 1)
    measure()
    const resized = new ResizeObserver(measure)
    resized.observe(element)
    if (element.firstElementChild) resized.observe(element.firstElementChild)
    return () => resized.disconnect()
  }, [])
  return (
    <div
      ref={box}
      data-slot="table-container"
      tabIndex={scrolls ? 0 : undefined}
      role={scrolls ? "region" : undefined}
      aria-label={scrolls ? "Table: scroll sideways to see all of it" : undefined}
      className="relative w-full min-w-0 overflow-x-auto rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <CardsTable.Provider value={cards}>
        <table
          data-slot="table"
          role={cards ? "table" : undefined}
          className={cn("w-full caption-bottom text-sm", className)}
          {...props}
        />
      </CardsTable.Provider>
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      role={useCardRole("rowgroup")}
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      role={useCardRole("rowgroup")}
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      role={useCardRole("row")}
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  const role = useCardRole(props.scope === "row" ? "rowheader" : "columnheader")
  return (
    <th
      data-slot="table-head"
      role={role}
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      role={useCardRole("cell")}
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
