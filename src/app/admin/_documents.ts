"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { LabelLayout } from "@/lib/label-layout";
import { prepareTab, showPdf } from "@/lib/pdf-fonts";
import { useTRPC } from "@/lib/trpc/client";
import type { inferRouterInputs } from "@trpc/server";
import type { AppRouter } from "@/server/root";
import { loadInvoicePdf, loadLabelsPdf } from "@/lib/browser-libs";

type LabelsInput = inferRouterInputs<AppRouter>["admin"]["labels"];

/** Invoice and shipping-label PDFs for admin pages. The PDF opens in a new tab (print from there) or downloads. */
export function useOrderDocs(onError: (message: string) => void) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"invoice" | "labels" | null>(null);

  async function run(kind: "invoice" | "labels", make: () => Promise<{ blob: Blob; name: string } | null>): Promise<boolean> {
    // Open the tab inside the click, before any waiting, or the browser blocks it as a pop-up.
    const tab = prepareTab();
    setBusy(kind);
    try {
      const out = await make();
      if (!out) {
        tab?.close();
        return false;
      }
      showPdf(out.blob, out.name, tab);
      return true;
    } catch (e) {
      tab?.close();
      onError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  return {
    busy,
    invoice: (id: number) =>
      run("invoice", async () => {
        const [data, { buildInvoicePdf }] = await Promise.all([qc.fetchQuery(trpc.admin.invoice.queryOptions({ id }, { staleTime: 0 })), loadInvoicePdf()]);
        return { blob: await buildInvoicePdf(data), name: `invoice-${data.number}.pdf` };
      }),
    labels: (input: LabelsInput, layout: LabelLayout) =>
      run("labels", async () => {
        const [data, { buildLabelsPdf }] = await Promise.all([qc.fetchQuery(trpc.admin.labels.queryOptions(input, { staleTime: 0 })), loadLabelsPdf()]);
        if (!data.labels.length) {
          onError("No paid orders to print labels for. Unpaid, cancelled and refunded orders are left out.");
          return null;
        }
        const name = data.labels.length === 1 ? `label-${data.labels[0].number}.pdf` : `labels-${data.labels.length}-orders.pdf`;
        return { blob: await buildLabelsPdf(data.labels, data.business, layout), name };
      }),
  };
}
