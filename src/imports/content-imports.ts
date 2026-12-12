import { and, desc, eq, lt, ne } from "drizzle-orm";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { mayOnArtist, requireOnArtist, type Actor } from "../admin/permissions";
import { CONTENT_TYPES } from "../admin/content-types";
import { checkFields } from "../admin/forms/problems";
import { isUuid } from "../admin/uuid";
import { WorkspaceError, type WorkspaceErrorCode } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, contentImports, media, type ContentImportResult, type ContentType, type ImportRowProblem } from "../db/schema";
import { log } from "../observability/log";
import { IMPORT_TYPES, type ImportField, type ImportValues, type MediaByName } from "./import-types";
import { readSpreadsheet, SpreadsheetError } from "./spreadsheet";

/**
 * Spreadsheet imports of Content (CONTEXT.md: Content import), in steps:
 * Staff upload a CSV or Excel file and say which Content type it holds;
 * match its columns to the type's fields (guessed from the headers); check
 * every row, seeing which would fail and why; then import, as Drafts or
 * published. Each row goes through the same checks, create and publish as
 * the admin's own forms, so an import can't make anything they couldn't.
 */

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const KEPT_FOR_MS = 7 * 24 * 60 * 60 * 1000;
/** Failing rows shown when checking; the count covers them all. */
const SHOWN_PROBLEMS = 200;

const SHEET_ERRORS: Record<SpreadsheetError["reason"], WorkspaceErrorCode> = {
  unreadable: "import-file-unreadable",
  empty: "import-file-empty",
  "too-many-rows": "import-too-many-rows",
  "too-many-columns": "import-too-many-columns",
};

export const isContentType = (value: string): value is ContentType => Object.hasOwn(CONTENT_TYPES, value);

/** The uploaded file read as a sheet, or a refusal of the "file" field. */
function readUpload(artistId: string, input: { contentType: string; fileName: string; bytes: Buffer }) {
  if (input.bytes.length === 0) throw new WorkspaceError("import-file-missing", "file");
  if (input.bytes.length > MAX_IMPORT_BYTES) throw new WorkspaceError("import-file-too-large", "file");
  try {
    return readSpreadsheet(input.bytes, input.fileName);
  } catch (error) {
    if (!(error instanceof SpreadsheetError)) throw error;
    log.info("import.refused", { artistId, contentType: input.contentType, reason: error.reason });
    throw new WorkspaceError(SHEET_ERRORS[error.reason], "file");
  }
}

/** Read an uploaded file and keep it for the next steps. */
export async function uploadImport(
  db: Db,
  actor: Actor,
  artistId: string,
  input: { contentType: string; fileName: string; bytes: Buffer; now?: Date },
) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { contentType, file: sheet } = checkFields({
    contentType: () => {
      if (!isContentType(input.contentType)) throw new WorkspaceError("import-type-invalid", "contentType");
      return input.contentType;
    },
    file: () => readUpload(artistId, input),
  });
  const now = input.now ?? new Date();
  // Imports never run are deleted after a week, whoever's they are.
  await db.delete(contentImports).where(and(ne(contentImports.status, "done"), lt(contentImports.createdAt, new Date(now.getTime() - KEPT_FOR_MS))));
  const [created] = await db
    .insert(contentImports)
    .values({
      artistId,
      contentType,
      fileName: input.fileName.slice(0, 200),
      headers: sheet.headers,
      rows: sheet.rows,
      rowNumbers: sheet.rowNumbers,
      createdBy: actor.id,
      createdAt: now,
    })
    .returning({ id: contentImports.id });
  log.info("import.uploaded", { artistId, importId: created.id, contentType: input.contentType, rows: sheet.rows.length, columns: sheet.headers.length });
  return created;
}

/** One of the Artist's imports, with the Artist's name, the fields its Content type takes and the columns matched to them. */
export async function findImport(db: Db, actor: Actor, artistId: string, importId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  if (!isUuid(importId)) throw new WorkspaceError("import-not-found");
  const [found] = await db
    .select({ row: contentImports, artistName: artists.name })
    .from(contentImports)
    .innerJoin(artists, eq(artists.id, contentImports.artistId))
    .where(and(eq(contentImports.id, importId), eq(contentImports.artistId, artistId)));
  if (!found) throw new WorkspaceError("import-not-found");
  const { fields } = IMPORT_TYPES[found.row.contentType];
  return {
    ...found.row,
    artistName: found.artistName,
    fields,
    columns: found.row.columns ?? guessColumns(fields, found.row.headers),
    mayPublish: await mayOnArtist(db, actor, artistId, "publish-content"),
  };
}

/** The Artist's recent imports, newest first. */
export async function listImports(db: Db, actor: Actor, artistId: string, page?: PageRequest) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const where = eq(contentImports.artistId, artistId);
  return fetchPage(page, () => countRows(db, contentImports, where), (limit, offset) =>
    limited(
      db
        .select({ id: contentImports.id, contentType: contentImports.contentType, fileName: contentImports.fileName, status: contentImports.status, createdAt: contentImports.createdAt })
        .from(contentImports)
        .where(where)
        .orderBy(desc(contentImports.createdAt), desc(contentImports.id))
        .$dynamic(),
      limit,
      offset,
    ),
  );
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Each field's column, guessed from the headers by its key, label and other usual names. A column is used once. */
export function guessColumns(fields: ImportField[], headers: string[]) {
  const columns: Record<string, number> = {};
  const used = new Set<number>();
  for (const field of fields) {
    const names = new Set([field.key, field.label, ...(field.aliases ?? [])].map(plain));
    const at = headers.findIndex((header, index) => !used.has(index) && names.has(plain(header)));
    if (at >= 0) {
      columns[field.key] = at;
      used.add(at);
    }
  }
  return columns;
}

/** Save which column fills each field, and whether to publish. Required fields must each have one. */
export async function chooseColumns(db: Db, actor: Actor, artistId: string, importId: string, form: FormData) {
  const found = await findImport(db, actor, artistId, importId);
  if (found.status !== "ready") throw new WorkspaceError("import-already-run");
  const columnOf = (field: ImportField) => () => {
    const chosen = String(form.get(`column-${field.key}`) ?? "");
    const index = /^\d+$/.test(chosen) ? Number(chosen) : -1;
    if (index >= 0 && index < found.headers.length) return index;
    if (field.required) throw new WorkspaceError("import-match-required", `column-${field.key}`);
    return null;
  };
  const publish = form.get("publish") === "publish";
  const chosen: Record<string, unknown> = checkFields({
    ...Object.fromEntries(found.fields.map((field) => [field.key, columnOf(field)])),
    publish: () => {
      if (publish && !found.mayPublish) throw new WorkspaceError("not-permitted", "publish");
    },
  });
  const columns: Record<string, number> = {};
  for (const field of found.fields) {
    const index = chosen[field.key];
    if (typeof index === "number") columns[field.key] = index;
  }
  await db.update(contentImports).set({ columns, publish }).where(eq(contentImports.id, found.id));
}

type Found = Awaited<ReturnType<typeof findImport>>;

const valuesOf = (found: Found, row: string[]): ImportValues =>
  Object.fromEntries(found.fields.map((field) => [field.key, found.columns[field.key] === undefined ? "" : (row[found.columns[field.key]] ?? "")]));

async function mediaByName(db: Db, artistId: string): Promise<MediaByName> {
  const rows = await db.select({ id: media.id, filename: media.filename, title: media.title, kind: media.kind }).from(media).where(eq(media.artistId, artistId));
  const byName: MediaByName = new Map();
  // File names win over titles: they are what a spreadsheet usually names.
  for (const row of rows) if (row.title && !byName.has(row.title.toLowerCase())) byName.set(row.title.toLowerCase(), row);
  for (const row of rows) byName.set(row.filename.toLowerCase(), row);
  return byName;
}

/** A row's number in the spreadsheet, as Staff see it. */
const rowNumberOf = (found: Found, index: number) => found.rowNumbers[index] ?? index + 2;

/** Why a row was refused, in words, naming the field: "Venue: Give it a name." */
function problemOf(found: Found, error: unknown) {
  if (!(error instanceof WorkspaceError)) return "Something went wrong with this row. Try again, or add it by hand.";
  const definition = IMPORT_TYPES[found.contentType];
  const key = error.field ? (definition.fieldOf?.[error.field] ?? error.field) : undefined;
  const label = found.fields.find((field) => field.key === key)?.label;
  return label ? `${label}: ${error.message}` : error.message;
}

/**
 * Every row checked as it would be imported, without saving anything: how
 * many are ready, which would be left out and why, and the first few as
 * they'd be read. URL names typed twice in the file are caught here too;
 * one already used by an existing item shows only when importing.
 */
export async function checkImport(db: Db, actor: Actor, artistId: string, importId: string) {
  const found = await findImport(db, actor, artistId, importId);
  const definition = IMPORT_TYPES[found.contentType];
  const library = await mediaByName(db, artistId);
  const failing: ImportRowProblem[] = [];
  const typedSlugs = new Set<string>();
  let failed = 0;
  for (const [index, row] of found.rows.entries()) {
    const values = valuesOf(found, row);
    try {
      await definition.check(db, artistId, definition.toInput(values, library));
      const slug = values.slug?.trim().toLowerCase();
      if (slug && typedSlugs.has(slug)) throw new WorkspaceError("slug-taken", "slug");
      if (slug) typedSlugs.add(slug);
    } catch (error) {
      if (!(error instanceof WorkspaceError)) log.error("import.row_failed", error, { artistId, importId: found.id, row: rowNumberOf(found, index) });
      failed++;
      if (failing.length < SHOWN_PROBLEMS) failing.push({ row: rowNumberOf(found, index), problem: problemOf(found, error) });
    }
  }
  const sample = found.rows.slice(0, 5).map((row, index) => ({ row: rowNumberOf(found, index), values: valuesOf(found, row) }));
  return { import: found, ready: found.rows.length - failed, failed, failing, sample };
}

/**
 * Import every row, as Drafts or published as chosen. A row that fails is
 * left out and listed; one whose publish is refused (such as an image with
 * no alt text yet) is kept as a Draft and listed. Runs once.
 */
export async function runImport(db: Db, actor: Actor, artistId: string, importId: string) {
  const found = await findImport(db, actor, artistId, importId);
  const [claimed] = await db
    .update(contentImports)
    .set({ status: "running" })
    .where(and(eq(contentImports.id, found.id), eq(contentImports.status, "ready")))
    .returning({ id: contentImports.id });
  if (!claimed) throw new WorkspaceError("import-already-run");
  const started = performance.now();
  const definition = IMPORT_TYPES[found.contentType];
  const publish = found.publish && found.mayPublish;
  const result: ContentImportResult = { rows: found.rows.length, created: 0, published: 0, keptAsDraft: [], failed: [] };
  const rowFailed = (index: number, error: unknown) => {
    if (!(error instanceof WorkspaceError)) log.error("import.row_failed", error, { artistId, importId: found.id, row: rowNumberOf(found, index) });
    return { row: rowNumberOf(found, index), problem: problemOf(found, error) };
  };
  try {
    const library = await mediaByName(db, artistId);
    for (const [index, row] of found.rows.entries()) {
      const values = valuesOf(found, row);
      let created: { id: string };
      try {
        created = await definition.create(db, actor, artistId, definition.toInput(values, library));
        result.created++;
      } catch (error) {
        result.failed.push(rowFailed(index, error));
        continue;
      }
      if (!publish) continue;
      try {
        await definition.publish(db, actor, artistId, created.id, values);
        result.published++;
      } catch (error) {
        result.keptAsDraft.push(rowFailed(index, error));
      }
    }
  } finally {
    // Whatever happens, the import ends: its result says how far it got, and its rows are no longer kept.
    await db.update(contentImports).set({ status: "done", result, rows: [] }).where(eq(contentImports.id, found.id));
    log.info("import.finished", {
      artistId,
      importId: found.id,
      contentType: found.contentType,
      rows: found.rows.length,
      created: result.created,
      published: result.published,
      keptAsDraft: result.keptAsDraft.length,
      failed: result.failed.length,
      durationMs: Math.round(performance.now() - started),
    });
  }
  return result;
}
