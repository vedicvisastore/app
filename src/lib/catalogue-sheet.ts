/**
 * The catalogue Excel file: one definition used for the format guide (Admin → Excel), the download, the upload
 * parser and the server's checks, so they can never disagree.
 *
 * Rules (the owner's): rows are matched by URL (the product's web address). A known URL is updated, a new one
 * creates a product; an empty URL is made from the name. SKU is optional (made from the name when empty). An empty
 * cell means "leave as it is". Nothing is ever deleted by a file; a dash (-) clears an optional value.
 */

export type SheetName = "Products" | "Boxes";
export type ColKey =
  | "url"
  | "sku"
  | "name"
  | "adminName"
  | "group"
  | "category"
  | "tagline"
  | "description"
  | "story"
  | "faqs"
  | "price"
  | "mrp"
  | "originalCost"
  | "otherCost"
  | "cost"
  | "legacyCost"
  | "worth"
  | "rating"
  | "reviews"
  | "stock"
  | "visibility"
  | "pinRank"
  | "boost"
  | "featured"
  | "comingSoon"
  | "launchAt"
  | "photos"
  | "videos"
  | "contents";

export type ColType = "url" | "sku" | "text" | "longtext" | "faqs" | "money" | "int" | "choice" | "yesno" | "date" | "photos" | "videos" | "contents";

export type Column = {
  key: ColKey;
  header: string;
  sheets: SheetName[];
  type: ColType;
  /** "always": every row needs it. "new": needed only when the product is new. */
  required?: "always" | "new";
  /** A dash (-) in this column clears the value. */
  clearable?: boolean;
  /** Shown in the file but not read back (worked out by the store). */
  readOnly?: SheetName[];
  width: number;
  help: string;
  example: string;
  choices?: string[];
};

export const VISIBILITY_CHOICES = ["In store", "Only in boxes", "Hidden", "Packing"];
/** "Only in boxes" = shown in the store but not sold alone (see src/lib/shelf.ts). */
export const VISIBILITY_VALUE: Record<string, "public" | "boxonly" | "hidden" | "internal"> = { "in store": "public", "only in boxes": "boxonly", hidden: "hidden", packing: "internal", public: "public", internal: "internal" };
export const VISIBILITY_LABEL = { public: "In store", boxonly: "Only in boxes", hidden: "Hidden", internal: "Packing" } as const;

export const COLUMNS: Column[] = [
  { key: "url", header: "URL", sheets: ["Products", "Boxes"], type: "url", width: 26, help: "The product's web address (vedicvisa.com/p/…). It decides which product the row is: a URL already in the store updates that product, a new one creates a product. Leave it empty for a new product and it is made from the name. To change a URL, use the product editor.", example: "tulsi-jap-mala" },
  { key: "sku", header: "SKU", sheets: ["Products", "Boxes"], type: "sku", width: 20, help: "A short product code. Optional: leave it empty and one is made from the name. Filling it changes the code.", example: "VV-TULS-JAP-MAL" },
  { key: "name", header: "Name", sheets: ["Products", "Boxes"], type: "text", required: "new", width: 30, help: "The name shoppers see.", example: "Tulsi Jap Mala" },
  { key: "adminName", header: "Admin name", sheets: ["Products", "Boxes"], type: "text", clearable: true, width: 24, help: "Only you see this, in the admin. A dash clears it.", example: "Tulsi mala, 108 beads, Mathura batch" },
  { key: "group", header: "Box group", sheets: ["Boxes"], type: "text", width: 18, help: "Boxes in the same group are shown together in the store.", example: "Bhakti Boxes", choices: ["Bhakti Boxes", "Japa Sets", "Shringar Kits"] },
  { key: "category", header: "Category", sheets: ["Products", "Boxes"], type: "text", clearable: true, width: 20, help: "A new category name is created for you. A dash removes the category.", example: "Jap Mala" },
  { key: "tagline", header: "Tagline", sheets: ["Products", "Boxes"], type: "text", clearable: true, width: 34, help: "One line under the name. Search engines also show it under the page title, so make it a clear 70 to 140 character summary with the words people search for. A dash clears it.", example: "Your first step into daily japa" },
  { key: "description", header: "Description", sheets: ["Products", "Boxes"], type: "longtext", clearable: true, width: 60, help: "The plain facts for a quick buy (what it is, what's in it, size, how to use), shown at the top next to the price. Short sections: a line starting with ## is a heading, a blank line starts a new paragraph, a line starting with - is a bullet point. The first paragraph is what search engines show when there is no tagline. A dash clears it.", example: "## About the Mala\nHand-knotted Tulsi beads for daily japa.\n\n## How to Use\n- Chant one mantra per bead\n- Keep it in a japa bag" },
  { key: "story", header: "Story", sheets: ["Products", "Boxes"], type: "longtext", clearable: true, width: 60, help: "Optional. The longer telling (where it comes from, what it means, how it's made), shown further down the product page as its own section, read like someone narrating it. Same format as Description: short paragraphs, ## for a heading. A dash clears it.", example: "In Vrindavan, Tulsi is worn close to the heart.\n\nThis mala is for the first quiet minutes of the day, one name on every bead." },
  { key: "faqs", header: "FAQs", sheets: ["Products", "Boxes"], type: "faqs", clearable: true, width: 60, help: `Questions shown on the product page (and to search engines). Each one as Q: question, next line A: answer, a blank line between them; up to 12. If filled, it replaces the product's FAQs. A dash removes them all.`, example: "Q: How do I clean it?\nA: Wipe it with a dry cloth.\n\nQ: Is it gift packed?\nA: Yes, every order is packed with care." },
  { key: "price", header: "Price ₹", sheets: ["Products", "Boxes"], type: "money", required: "new", width: 11, help: "Selling price in rupees. For Packing items it is what the item adds to a box's Worth (delivery items add nothing).", example: "500" },
  { key: "mrp", header: "MRP ₹", sheets: ["Products", "Boxes"], type: "money", clearable: true, width: 11, help: "Struck-through price. Shown only when higher than the price. A dash removes it.", example: "650" },
  { key: "originalCost", header: "Original Price ₹ (PoP)", sheets: ["Products", "Boxes"], type: "money", readOnly: ["Boxes"], width: 14, help: "PoP: what one unit costs you from the supplier. For boxes it is worked out from the contents (each item's Your Cost, packing and delivery included), so it is only shown.", example: "100" },
  { key: "otherCost", header: "Other Costs ₹ (POC)", sheets: ["Products", "Boxes"], type: "money", width: 13, help: "POC: any other cost for one unit (freight in, labelling, wastage). For a box: what it costs on top of its contents (assembly, labour). Your Cost = PoP + POC.", example: "20" },
  { key: "cost", header: "Your Cost ₹", sheets: ["Products", "Boxes"], type: "money", readOnly: ["Products", "Boxes"], width: 11, help: "Original Price (PoP) + Other Costs (POC), worked out by the store, so it is only shown. Profit and margin use it.", example: "120" },
  { key: "worth", header: "Worth ₹", sheets: ["Boxes"], type: "money", readOnly: ["Boxes"], width: 11, help: "What shoppers see as \"Worth ₹X if bought separately\": every item inside at its price, packing included, delivery not. Worked out from the contents, so it is only shown. To change it, change the items' prices on the Products sheet.", example: "1635" },
  { key: "rating", header: "Rating", sheets: ["Products", "Boxes"], type: "text", readOnly: ["Products", "Boxes"], width: 9, help: "Average stars (1 to 5) from published reviews, as shoppers see it. Demo reviews don't count. Only shown: reviews are managed in Admin → Reviews.", example: "4.6" },
  { key: "reviews", header: "Reviews", sheets: ["Products", "Boxes"], type: "int", readOnly: ["Products", "Boxes"], width: 9, help: "How many published reviews the product has. Only shown.", example: "12" },
  { key: "stock", header: "Stock", sheets: ["Products", "Boxes"], type: "int", clearable: true, width: 9, help: "Units in hand. A number sets the count (recorded in the stock ledger). A dash stops tracking stock. Boxes usually leave this empty: they follow their items.", example: "40" },
  { key: "visibility", header: "Visibility", sheets: ["Products", "Boxes"], type: "choice", choices: VISIBILITY_CHOICES, width: 12, help: "In store; Only in boxes (page can be viewed, but it isn't sold on its own; single products only); Hidden (no page); or Packing (packing material and delivery, never shown). New products default to Hidden.", example: "In store" },
  { key: "pinRank", header: "Pin position", sheets: ["Products", "Boxes"], type: "int", clearable: true, width: 11, help: "1 shows first in the shop. A dash unpins.", example: "1" },
  { key: "boost", header: "Trending boost", sheets: ["Products", "Boxes"], type: "int", width: 12, help: "Extra trending points (one sale = 10).", example: "0" },
  { key: "featured", header: "Featured", sheets: ["Products", "Boxes"], type: "yesno", width: 10, help: "Yes or No.", example: "No", choices: ["Yes", "No"] },
  { key: "comingSoon", header: "Launching soon", sheets: ["Products", "Boxes"], type: "yesno", width: 12, help: "Yes shows a Launching soon tag and stops sales until the launch date.", example: "No", choices: ["Yes", "No"] },
  { key: "launchAt", header: "Launch date", sheets: ["Products", "Boxes"], type: "date", clearable: true, width: 18, help: "When it goes on sale by itself, India time (2026-12-25 10:00). A dash clears it.", example: "2026-12-25 10:00" },
  { key: "photos", header: "Photos", sheets: ["Products", "Boxes"], type: "photos", width: 40, help: "Photo links, one per line (the first is the cover). If filled, it replaces the photo list. Upload new photos in the product editor and copy their links.", example: "https://media.vedicvisa.com/products/2026/11/abc.jpg" },
  { key: "videos", header: "Videos", sheets: ["Products", "Boxes"], type: "videos", clearable: true, width: 40, help: "Instagram reel or YouTube links (unboxing, how to use), one per line, up to 6. They play right on the product page. If filled, it replaces the list. A dash removes them all.", example: "https://www.instagram.com/reel/C9xYz12AbCd/" },
  { key: "contents", header: "Contents", sheets: ["Boxes"], type: "contents", width: 40, help: "What goes in the box: one item per line as URL (or SKU) x quantity. If filled, it replaces the box's contents. Include packing items too, so cost and stock stay right.", example: "tulsi-jap-mala x 1\ngopi-chandan x 2" },
];

/**
 * Columns of older files that are still read. "Cost ₹" (before the cost split) was the whole cost: on upload it
 * sets the original price to Cost minus the product's other costs, so Your Cost ends up as the file says.
 */
export const LEGACY_COLUMNS: Column[] = [
  { key: "legacyCost", header: "Cost ₹", sheets: ["Products", "Boxes"], type: "money", readOnly: ["Boxes"], width: 11, help: "Old files: the whole cost of one unit.", example: "120" },
];

export const columnsFor = (sheet: SheetName) => COLUMNS.filter((c) => c.sheets.includes(sheet));
export const headerOf = (c: Column) => (c.required === "always" ? `${c.header} *` : c.header);
const norm = (s: string) => s.toLowerCase().replace(/[*₹()]/g, "").replace(/\s+/g, " ").trim();
export const columnByHeader = (sheet: SheetName, header: string) =>
  [...columnsFor(sheet), ...LEGACY_COLUMNS.filter((c) => c.sheets.includes(sheet))].find((c) => norm(c.header) === norm(header));

/** One row read from the file: raw cell text by column, exactly as typed (trimmed). */
export type RawRow = { sheet: SheetName; row: number; cells: Partial<Record<ColKey, string>> };

export const ROW_LIMIT = 2000;
