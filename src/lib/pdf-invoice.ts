/**
 * Order invoice as an A4 PDF, built in the browser (loaded only when someone downloads one).
 * Invoice number = order number. With a GST number in Settings the heading says "Tax Invoice" and shows it;
 * prices are GST-inclusive and there's no HSN / tax split yet.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { addressLines, type InvoiceData } from "./documents";
import { rupeesInWords } from "./money-words";
import { LOGO_BW, logoBw, PDF_FONT, pdfSafe, usePdfFont } from "./pdf-fonts";
import { formatDate, inr } from "./utils";

const INK: [number, number, number] = [17, 24, 39];
const SOFT: [number, number, number] = [100, 108, 120];
const LINE: [number, number, number] = [225, 228, 233];
const BAND: [number, number, number] = [245, 246, 248];

export async function buildInvoicePdf(d: InvoiceData): Promise<Blob> {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const [logo] = await Promise.all([logoBw(), usePdfFont(doc)]);
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 16;
  const b = d.business;
  const t = pdfSafe;
  const font = (size: number, weight: "normal" | "bold" = "normal", color = INK) => doc.setFont(PDF_FONT, weight).setFontSize(size).setTextColor(...color);

  // Logo and seller, top left
  const logoH = 17;
  doc.addImage(logo, "PNG", M, M - 2, logoH * LOGO_BW.ratio, logoH, "logo-bw", "FAST");
  let y = M + logoH + 3;
  font(11, "bold");
  doc.text(t(b.name), M, y);
  y += 5;
  font(9, "normal", SOFT);
  const sellerLines = [...(b.address ?? "").split("\n").map((l) => l.trim()).filter(Boolean), [b.email, b.phone].filter(Boolean).join("  ·  "), b.gstin ? `GSTIN: ${b.gstin}` : ""].filter(Boolean);
  for (const l of sellerLines) {
    doc.text(t(l), M, y, { maxWidth: 95 });
    y += 4.4;
  }

  // Invoice heading and facts, top right
  const right = W - M;
  font(18, "bold");
  doc.text(b.gstin ? "Tax Invoice" : "Invoice", right, M + 4, { align: "right" });
  const facts: [string, string][] = [
    ["Invoice no.", d.number],
    ["Invoice date", formatDate(d.paidAt ?? d.placedAt)],
    ["Order date", formatDate(d.placedAt)],
    ["Payment", d.paymentId?.startsWith("admin_test") || d.paymentId?.startsWith("mock") ? "Test order (not charged)" : d.paidAt ? "Paid online" : "Not paid"],
  ];
  let fy = M + 11;
  for (const [k, v] of facts) {
    font(9, "normal", SOFT);
    doc.text(k, right - 42, fy, { align: "right" });
    font(9, "bold");
    doc.text(t(v), right, fy, { align: "right" });
    fy += 5;
  }
  if (d.status === "cancelled" || d.status === "refunded") {
    font(13, "bold", [185, 28, 28]);
    doc.text(d.status === "refunded" ? "REFUNDED" : "CANCELLED", right, fy + 3, { align: "right" });
    fy += 8;
  }

  // Customer
  y = Math.max(y, fy) + 5;
  doc.setDrawColor(...LINE).setLineWidth(0.3).line(M, y, right, y);
  y += 7;
  font(8, "bold", SOFT);
  doc.text("BILLED AND SHIPPED TO", M, y);
  y += 5;
  const a = d.address;
  font(10.5, "bold");
  doc.text(t(a.name), M, y);
  y += 5;
  font(9.5);
  for (const l of [...addressLines(a), `PIN ${a.pincode}`, `Phone ${a.phone}`, d.email]) {
    doc.text(t(l), M, y, { maxWidth: 110 });
    y += 4.6;
  }

  // Items
  autoTable(doc, {
    startY: y + 4,
    margin: { left: M, right: M, bottom: 24 },
    head: [["#", "Item", "Qty", "Price", "Amount"]],
    body: d.items.map((it, i) => [String(i + 1), t(it.name), String(it.qty), inr(it.unitPrice), inr(it.lineTotal)]),
    theme: "plain",
    styles: { font: PDF_FONT, fontSize: 9.5, textColor: INK, cellPadding: { top: 2.6, bottom: 2.6, left: 2, right: 2 }, lineColor: LINE, lineWidth: { bottom: 0.2 }, valign: "middle" },
    headStyles: { fontStyle: "bold", textColor: SOFT, fontSize: 8, fillColor: BAND, lineWidth: { bottom: 0.3 } },
    columnStyles: { 0: { cellWidth: 9, textColor: SOFT }, 2: { cellWidth: 14, halign: "center" }, 3: { cellWidth: 28, halign: "right" }, 4: { cellWidth: 30, halign: "right" } },
    didParseCell: (c) => {
      if (c.section === "head" && c.column.index >= 3) c.cell.styles.halign = "right";
      if (c.section === "head" && c.column.index === 2) c.cell.styles.halign = "center";
    },
  });

  // Totals, right aligned under the table
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ty = (doc as any).lastAutoTable.finalY + 7;
  if (ty > H - 70) {
    doc.addPage();
    ty = M + 6;
  }
  const rows: [string, string, boolean?][] = [
    ["Subtotal", inr(d.subtotal)],
    ...d.discounts.map((x) => [t(x.code ? `${x.label} (${x.code})` : x.label), x.amount ? `- ${inr(x.amount)}` : "Applied"] as [string, string]),
    ["Shipping", d.shippingFee ? inr(d.shippingFee) : "Free"],
  ];
  const labelX = right - 34;
  for (const [k, v] of rows) {
    font(9.5, "normal", SOFT);
    doc.text(k, labelX, ty, { align: "right", maxWidth: 80 });
    font(9.5);
    doc.text(v, right, ty, { align: "right" });
    ty += 5.6;
  }
  doc.setDrawColor(...INK).setLineWidth(0.4).line(right - 85, ty - 2, right, ty - 2);
  ty += 4;
  font(12, "bold");
  doc.text(d.paidAt ? "Total paid" : "Total", labelX, ty, { align: "right" });
  doc.text(inr(d.total), right, ty, { align: "right" });
  ty += 8;
  font(8.5, "normal", SOFT);
  doc.text(`Amount in words: ${rupeesInWords(d.total)}`, right, ty, { align: "right", maxWidth: 140 });
  if (b.gstin) {
    ty += 5;
    doc.text("Prices include GST.", right, ty, { align: "right" });
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE).setLineWidth(0.3).line(M, H - 18, right, H - 18);
    font(8, "normal", SOFT);
    doc.text(t(`Thank you for shopping with ${b.name}. This is a computer-generated invoice and needs no signature.`), M, H - 13);
    const help = [b.email, b.phone].filter(Boolean).join("  ·  ");
    if (help) doc.text(t(`Questions: ${help}`), M, H - 9);
    if (pages > 1) doc.text(`Page ${p} of ${pages}`, right, H - 9, { align: "right" });
  }
  return doc.output("blob");
}
