/**
 * Catalogue workbook, built and read in the browser (keeps the server light). Columns come from catalogue-sheet.ts.
 * The downloaded file is also the template: edit it and upload it back.
 */
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { faqsToText, type Faq } from "./rich-text";
import { COLUMNS, columnByHeader, columnsFor, headerOf, VISIBILITY_CHOICES, VISIBILITY_LABEL, type ColKey, type RawRow, type SheetName } from "./catalogue-sheet";

export type CatalogueData = {
  categories: string[];
  products: {
    url: string;
    sku: string;
    kind: "single" | "bundle";
    name: string;
    adminName: string | null;
    group: string | null;
    category: string | null;
    tagline: string | null;
    description: string | null;
    story: string | null;
    faqs: Faq[];
    price: number;
    mrp: number | null;
    /** Your cost = originalCost (PoP) + otherCost (POC). */
    cost: number;
    originalCost: number;
    otherCost: number;
    /** Boxes: "worth if bought separately" (shown only). */
    worth?: number | null;
    /** Published, non-demo reviews (shown only). */
    rating?: { average: number; count: number } | null;
    stock: number | null;
    visibility: "public" | "hidden" | "internal";
    pinRank: number | null;
    boost: number;
    featured: boolean;
    comingSoon: boolean;
    boxOnly: boolean;
    launchAt: Date | string | null;
    photos: string[];
    videos: string[];
    contents: { url: string; qty: number }[];
  }[];
};

const SHYAM = "FF141C4C";
const GOLD = "FFEFB233";
const PAPER = "FFF2F7FB";
const GREY = "FFE6EAF0";
const IST = 5.5 * 3600_000;
const rupees = (paise: number) => Math.round(paise) / 100;
const istText = (d: Date | string | null) => (d ? new Date(new Date(d).getTime() + IST).toISOString().slice(0, 16).replace("T", " ") : "");

/** The catalogue as a workbook: Read me, Products, Boxes, Categories. Empty `products` gives a blank template. */
export async function buildCatalogueWorkbook(data: CatalogueData): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "VedicVisa admin";
  wb.created = new Date();
  readMe(wb.addWorksheet("Read me", { properties: { tabColor: { argb: GOLD } } }));

  for (const sheet of ["Products", "Boxes"] as SheetName[]) {
    const ws = wb.addWorksheet(sheet, { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }], properties: { tabColor: { argb: SHYAM } } });
    const cols = columnsFor(sheet);
    ws.columns = cols.map((c) => ({ header: headerOf(c), key: c.key, width: c.width }));
    const head = ws.getRow(1);
    head.height = 30;
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      const ro = c.readOnly?.includes(sheet);
      cell.font = { bold: true, color: { argb: ro ? "FF5B6478" : "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ro ? GREY : SHYAM } };
      cell.alignment = { vertical: "middle", wrapText: true };
      cell.note = `${c.help}${ro ? "\n(Shown only: not read back.)" : ""}\nExample: ${c.example}`;
    });
    const rows = data.products.filter((p) => (sheet === "Boxes") === (p.kind === "bundle"));
    for (const p of rows) {
      ws.addRow({
        url: p.url,
        sku: p.sku,
        name: p.name,
        adminName: p.adminName ?? "",
        group: p.group ?? "",
        category: p.category ?? "",
        tagline: p.tagline ?? "",
        description: p.description ?? "",
        story: p.story ?? "",
        faqs: faqsToText(p.faqs),
        price: rupees(p.price),
        mrp: p.mrp != null ? rupees(p.mrp) : "",
        originalCost: rupees(p.originalCost),
        otherCost: rupees(p.otherCost),
        cost: rupees(p.cost),
        worth: p.worth != null ? rupees(p.worth) : "",
        rating: p.rating ? p.rating.average.toFixed(1) : "",
        reviews: p.rating?.count ?? "",
        stock: p.stock ?? "",
        visibility: VISIBILITY_LABEL[p.visibility === "public" && p.boxOnly ? "boxonly" : p.visibility],
        pinRank: p.pinRank ?? "",
        boost: p.boost,
        featured: p.featured ? "Yes" : "No",
        comingSoon: p.comingSoon ? "Yes" : "No",
        launchAt: istText(p.launchAt),
        photos: p.photos.join("\n"),
        videos: (p.videos ?? []).join("\n"),
        contents: p.contents.map((c) => `${c.url} x ${c.qty}`).join("\n"),
      });
    }
    // Formats and pick-lists also on 300 empty rows below, so new rows typed there get them too.
    const last = rows.length + 300;
    cols.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      if (c.type === "money") col.numFmt = "#,##0.##";
      if (c.type === "longtext" || c.type === "faqs" || c.type === "photos" || c.type === "videos" || c.type === "contents") col.alignment = { wrapText: true, vertical: "top" };
      if (c.readOnly?.includes(sheet)) col.font = { color: { argb: "FF5B6478" } };
      const list = c.key === "visibility" ? VISIBILITY_CHOICES : c.type === "yesno" ? ["Yes", "No"] : c.key === "group" ? c.choices : null;
      const letter = col.letter;
      for (let r = 2; r <= last; r++) {
        const cell = ws.getCell(`${letter}${r}`);
        if (list) cell.dataValidation = { type: "list", allowBlank: true, formulae: [`"${list.join(",")}"`], showErrorMessage: true, errorTitle: c.header, error: `Choose ${list.join(", ")} (or leave empty).` };
        else if (c.key === "category" && data.categories.length) cell.dataValidation = { type: "list", allowBlank: true, formulae: [`Categories!$A$2:$A$${data.categories.length + 1}`], showErrorMessage: false };
      }
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  }

  const cats = wb.addWorksheet("Categories");
  cats.columns = [{ header: "Category", key: "c", width: 30 }];
  cats.getRow(1).font = { bold: true };
  data.categories.forEach((c) => cats.addRow({ c }));

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

/** Rules for whoever fills the text columns; written so the file can be handed to an AI as is. */
export const AI_GUIDE = [
  "Fill only Name, Tagline, Description, Story and FAQs (and Category if needed). Keep URL exactly as it is: it decides which product the row is. Leave every other cell as it is or empty.",
  "Tagline: one sentence of 70 to 140 characters saying what it is and who it is for, with the words people search for (e.g. Tulsi japa mala, Gopi Chandan tilak). Search engines show it under the page title.",
  "Description: the plain facts for a quick buy. 120 to 300 words in 3 to 5 short sections. Each section starts with a heading line beginning with ## (Title Case, e.g. ## How to Use), then 1 to 3 sentences or bullet lines beginning with - . No one long paragraph.",
  "Story (optional): 150 to 400 words told like someone narrating it to a friend: where it comes from, what it means in daily bhakti, how it is used or made. Short paragraphs of 2 to 3 sentences, warm and calm, no lists of facts (those go in Description). Only true things.",
  "FAQs: 3 to 5 questions shoppers really ask (use, care, who it suits, gifting, what is inside). Each as a line Q: question, the next line A: answer in one or two sentences, and a blank line before the next Q:.",
  "Only facts that are true for this product. Don't invent bead counts, sizes, materials, origin or health benefits; if unsure, leave it out. No em dashes, no hype words, plain Indian English; Hindi words in Latin letters are welcome (naam jap, tilak, shringar).",
];

function readMe(ws: ExcelJS.Worksheet) {
  ws.columns = [{ width: 22 }, { width: 14 }, { width: 14 }, { width: 70 }, { width: 34 }];
  ws.addRow(["VedicVisa catalogue file"]).font = { bold: true, size: 16, color: { argb: SHYAM } };
  ws.addRow([]);
  const rules = [
    "Each row is one product. The URL decides which one: a URL already in the store updates that product, a new URL creates a new product. For a new product you can leave URL and SKU empty: both are made from the name.",
    "An empty cell means: leave it as it is. Only filled cells change anything.",
    "Nothing is ever deleted by this file. To hide a product, set Visibility to Hidden.",
    "A dash (-) clears an optional value (admin name, category, tagline, description, story, FAQs, MRP, pin, launch date). In Stock, a dash stops tracking stock.",
    "Single items go on the Products sheet, boxes and sets on the Boxes sheet.",
    "Box contents: one item per line, as URL (or SKU) x quantity. Filling it replaces the box's list. A box's Original Price (PoP) and Worth are worked out from its contents (Worth = items and packing at their prices, not delivery); its Other Costs (POC) you can fill.",
    "Your Cost = Original Price (PoP) + Other Costs (POC). Fill PoP and POC; Your Cost is worked out and only shown. A change to an item's cost also changes every box it is in.",
    "Upload the file in Admin → Excel. You'll see every change and any problem before anything is saved.",
  ];
  rules.forEach((r, i) => {
    const row = ws.addRow([`${i + 1}.`, r]);
    ws.mergeCells(row.number, 2, row.number, 5);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.height = 30;
  });
  ws.addRow([]);
  ws.addRow(["Writing product text (also with ChatGPT, Claude or another AI)"]).font = { bold: true, size: 13, color: { argb: SHYAM } };
  AI_GUIDE.forEach((r) => {
    const row = ws.addRow(["•", r]);
    ws.mergeCells(row.number, 2, row.number, 5);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.height = 30;
  });
  ws.addRow([]);
  const head = ws.addRow(["Column", "Sheets", "Needed", "What it means", "Example"]);
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: SHYAM } };
  });
  for (const c of COLUMNS) {
    const row = ws.addRow([c.header, c.sheets.join(", "), c.required === "always" ? "Always" : c.required === "new" ? "New products" : c.readOnly ? (c.readOnly.length === c.sheets.length ? "Shown only" : "Shown only (boxes)") : "", c.help, c.example]);
    row.alignment = { wrapText: true, vertical: "top" };
    row.getCell(1).font = { bold: true };
    if (row.number % 2) row.eachCell((cell) => (cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PAPER } }));
  }
}

// ── Reading an uploaded file ────────────────────────────────

function text(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) {
    // Excel keeps dates without a time zone; exceljs hands them over as UTC wall time.
    return v.toISOString().slice(0, 16).replace("T", " ").replace(/ 00:00$/, "");
  }
  if (typeof v === "object") {
    if ("result" in v) return text(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("hyperlink" in v) return String((v as { text?: string; hyperlink: string }).text ?? v.hyperlink);
    if ("text" in v) return String(v.text);
    return "";
  }
  return String(v);
}

/**
 * Cell notes (comments) are only help text, but exceljs crashes ("reading 'comments'") on notes saved by other
 * programs (e.g. Python/openpyxl puts them in xl/comments/comment1.xml). If loading fails, drop the notes and retry.
 */
async function withoutNotes(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(buf);
  for (const name of Object.keys(zip.files)) {
    if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(name)) {
      const xml = await zip.file(name)!.async("string");
      zip.file(name, xml.replace(/<Relationship\b[^>]*\/relationships\/(comments|vmlDrawing)"[^>]*\/>/g, ""));
    }
  }
  return zip.generateAsync({ type: "arraybuffer" });
}

async function loadWorkbook(buf: ArrayBuffer): Promise<ExcelJS.Workbook> {
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    return wb;
  } catch {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await withoutNotes(buf));
    return wb;
  }
}

export async function parseCatalogueWorkbook(buf: ArrayBuffer): Promise<{ rows: RawRow[]; warnings: string[] }> {
  const wb = await loadWorkbook(buf);
  const rows: RawRow[] = [];
  const warnings: string[] = [];
  let found = 0;
  for (const sheet of ["Products", "Boxes"] as SheetName[]) {
    const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === sheet.toLowerCase());
    if (!ws) continue;
    found++;
    let headerRow = 0;
    const map = new Map<number, ColKey>();
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (headerRow) return;
      const first = text(row.getCell(1).value).trim();
      if (/^(url|sku)\b/i.test(first)) {
        headerRow = n;
        row.eachCell((cell, col) => {
          const c = columnByHeader(sheet, text(cell.value));
          if (c) map.set(col, c.key);
          else if (text(cell.value).trim()) warnings.push(`${sheet}: column “${text(cell.value)}” isn't one the store reads, so it is skipped.`);
        });
      }
    });
    if (!headerRow) {
      warnings.push(`${sheet}: no header row starting with URL or SKU, so the sheet was skipped.`);
      continue;
    }
    ws.eachRow({ includeEmpty: false }, (row, n) => {
      if (n <= headerRow) return;
      const cells: RawRow["cells"] = {};
      let any = false;
      map.forEach((key, col) => {
        const v = text(row.getCell(col).value).trim();
        if (v) {
          cells[key] = v;
          any = true;
        }
      });
      if (any) rows.push({ sheet, row: n, cells });
    });
  }
  if (!found) throw new Error("This doesn't look like the catalogue file: it needs a sheet called Products or Boxes. Download the catalogue to get one.");
  return { rows, warnings };
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
