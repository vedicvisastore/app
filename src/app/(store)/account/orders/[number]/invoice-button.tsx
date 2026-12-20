"use client";
import { useQueryClient } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { useState } from "react";
import { Spinner } from "@/components/ui";
import { prepareTab, showPdf } from "@/lib/pdf-fonts";
import { useTRPC } from "@/lib/trpc/client";
import { loadInvoicePdf } from "@/lib/browser-libs";

/** Shopper's own invoice as a PDF (built in the browser). */
export function InvoiceButton({ number }: { number: string }) {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          const tab = prepareTab();
          setBusy(true);
          setError("");
          try {
            const [data, { buildInvoicePdf }] = await Promise.all([qc.fetchQuery(trpc.account.invoice.queryOptions({ number })), loadInvoicePdf()]);
            showPdf(await buildInvoicePdf(data), `invoice-${number}.pdf`, tab);
          } catch {
            tab?.close();
            setError("Couldn't make the invoice. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-paper px-4 text-sm font-bold hover:border-royal hover:text-royal disabled:opacity-60"
      >
        {busy ? <Spinner className="size-4" /> : <FileText className="size-4" aria-hidden />} Download Invoice
      </button>
      {error && <p className="mt-2 text-center text-xs text-gulal">{error}</p>}
    </div>
  );
}
