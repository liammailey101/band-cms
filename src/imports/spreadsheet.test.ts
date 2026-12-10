import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_COLUMNS, readCsv, readSpreadsheet, SpreadsheetError } from "./spreadsheet";

const file = (name: string) => readFileSync(path.join(__dirname, "../../tests/files", name));

describe("reading CSV", () => {
  it("reads quoted cells with commas, line breaks and doubled quotes", () => {
    expect(readCsv('Venue,Notes\r\n"Ulster Hall, Belfast","Said ""hello""\nthen left"\r\nBarrowland,\n')).toEqual([
      ["Venue", "Notes"],
      ["Ulster Hall, Belfast", 'Said "hello"\nthen left'],
      ["Barrowland", ""],
    ]);
  });

  it("finds a semicolon or tab separator, as Excel in some countries saves", () => {
    expect(readCsv("Date;Venue\n1979-03-02;Ulster Hall")).toEqual([["Date", "Venue"], ["1979-03-02", "Ulster Hall"]]);
    expect(readCsv("Date\tVenue\n1979-03-02\tUlster Hall")).toEqual([["Date", "Venue"], ["1979-03-02", "Ulster Hall"]]);
  });

  it("takes headers from the first filled row, drops empty rows, and reads the Windows encoding and a BOM", () => {
    const windows = Buffer.concat([Buffer.from("\n\nVenue,City\n,\nCaf"), Buffer.from([0xe9]), Buffer.from(",Derry\n")]);
    expect(readSpreadsheet(windows, "gigs.csv")).toEqual({ headers: ["Venue", "City"], rows: [["Café", "Derry"]], rowNumbers: [5] });
    expect(readSpreadsheet(Buffer.from("﻿Venue\nCafé"), "gigs.CSV")).toEqual({ headers: ["Venue"], rows: [["Café"]], rowNumbers: [2] });
  });

  it("refuses files with no rows, too many columns, or of another kind", () => {
    expect(() => readSpreadsheet(Buffer.from("Venue\n"), "a.csv")).toThrow(SpreadsheetError);
    expect(() => readSpreadsheet(Buffer.from(Array.from({ length: MAX_COLUMNS + 1 }, (_, i) => `c${i}`).join(",") + "\n" + "x"), "a.csv")).toThrow("too-many-columns");
    expect(() => readSpreadsheet(Buffer.from("x"), "a.pdf")).toThrow("unreadable");
    expect(() => readSpreadsheet(Buffer.from("not a zip at all"), "a.xlsx")).toThrow("unreadable");
  });
});

describe("reading Excel", () => {
  it("reads dates from workbooks on the 1904 date system, as older Mac Excel saves", () => {
    expect(readSpreadsheet(file("mac-1904.xlsx"), "mac-1904.xlsx").rows).toEqual([["1979-03-02", "Ulster Hall"]]);
  });

  it("reads the first sheet, with dates and times as Staff typed them", () => {
    expect(readSpreadsheet(file("gigs.xlsx"), "gigs.xlsx")).toEqual({
      headers: ["Date", "Doors", "Venue", "City", "Capacity"],
      rows: [
        ["1979-03-02", "20:30", "Ulster Hall", "Belfast", "1000"],
        ["1980-11-15", "", "Hammersmith Odeon & Co", "Londón", ""],
        ["2026-12-10", "19:00", "Line one\nLine two", "", "3.5"],
        ["2027-01-02 21:15", "", "Custom date row", "", ""],
      ],
      rowNumbers: [2, 3, 5, 6],
    });
  });
});
