/**
 * Loaders for the browser-only document libraries (exceljs + jszip, jspdf + jspdf-autotable).
 *
 * Client components are also compiled for server rendering, and every `import()` target in
 * them becomes a server chunk that ends up in the Cloudflare Worker bundle (free plan cap:
 * 3 MB gzip), even if it only ever runs on a click. The `typeof window` check is replaced
 * with a constant at build time, so on the server the import below is dead code and the
 * bundler leaves the library out. Always load these modules through here, inside the click.
 */
const BROWSER_ONLY = "This runs in the browser only.";

export function loadExcelCatalogue() {
  if (typeof window === "undefined") return Promise.reject(new Error(BROWSER_ONLY));
  return import("./excel-catalogue");
}

export function loadExcelReport() {
  if (typeof window === "undefined") return Promise.reject(new Error(BROWSER_ONLY));
  return import("./excel-report");
}

export function loadInvoicePdf() {
  if (typeof window === "undefined") return Promise.reject(new Error(BROWSER_ONLY));
  return import("./pdf-invoice");
}

export function loadLabelsPdf() {
  if (typeof window === "undefined") return Promise.reject(new Error(BROWSER_ONLY));
  return import("./pdf-labels");
}

export function loadBoxContentsPdf() {
  if (typeof window === "undefined") return Promise.reject(new Error(BROWSER_ONLY));
  return import("./pdf-box-contents");
}
