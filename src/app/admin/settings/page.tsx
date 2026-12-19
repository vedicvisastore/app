"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Spinner , PageLoader } from "@/components/ui";
import type { StoreSettings } from "@/lib/settings-defaults";
import { useTRPC } from "@/lib/trpc/client";
import { formatDate } from "@/lib/utils";
import { Card, Field, MoneyInput, PageHeader, Toggle, useToast } from "../_ui";

export default function SettingsPage() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const { data } = useQuery(trpc.admin.settings.queryOptions());
  const hooks = useQuery(trpc.admin.webhookLog.queryOptions());
  const [s, setS] = useState<StoreSettings | null>(null);
  useEffect(() => {
    if (data && !s) {
      const { integrations: _i, ...rest } = data;
      setS(rest);
    }
  }, [data, s]);
  const save = useMutation(trpc.admin.saveSettings.mutationOptions({ onSuccess: () => { qc.invalidateQueries({ queryKey: trpc.admin.settings.queryKey() }); toast("Settings saved"); }, onError: (e) => toast(e.message, "error") }));

  if (!data || !s) return <PageLoader />;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const integ = [
    { ok: data.integrations.razorpay, label: "Razorpay payments", fix: "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET" },
    { ok: data.integrations.razorpayWebhook, label: "Razorpay webhook", fix: `Add ${origin}/api/webhooks/razorpay in Razorpay (events: payment.captured, order.paid) and set RAZORPAY_WEBHOOK_SECRET` },
    { ok: data.integrations.email, label: "Emails (Resend)", fix: "Set RESEND_API_KEY and verify your domain in Resend" },
    { ok: data.integrations.r2, label: "Media storage (Cloudflare R2)", fix: "Set the R2_* variables; until then uploads are saved locally" },
    { ok: data.integrations.shippingWebhook, label: "Shipping webhook (optional)", fix: "Set SHIPPING_WEBHOOK_SECRET to accept courier updates" },
  ];

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-6 xl:grid-cols-2">
        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(s);
          }}
        >
          <Card className="space-y-4 p-5">
            <h2 className="font-sans text-lg font-bold">Shipping</h2>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Shipping fee"><MoneyInput value={s.shippingFee} onChange={(v) => setS({ ...s, shippingFee: v ?? 0 })} /></Field>
              <Field label="Free shipping from" hint="Cart total after discounts. 0 = always free."><MoneyInput value={s.freeShippingThreshold} onChange={(v) => setS({ ...s, freeShippingThreshold: v ?? 0 })} /></Field>
              <Field label="Delivery estimate, from (days)"><input type="number" min={1} value={s.deliveryDaysMin} onChange={(e) => setS({ ...s, deliveryDaysMin: Number(e.target.value) || 1 })} className="field" /></Field>
              <Field label="to (days)"><input type="number" min={1} value={s.deliveryDaysMax} onChange={(e) => setS({ ...s, deliveryDaysMax: Number(e.target.value) || 1 })} className="field" /></Field>
            </div>
          </Card>
          <Card className="space-y-4 p-5">
            <h2 className="font-sans text-lg font-bold">Store</h2>
            <p className="rounded-xl bg-sky/50 px-4 py-3 text-sm text-ink-soft">
              The scrolling strip at the top of the store is edited in <Link href="/admin/ribbon" className="font-bold text-royal">Top ribbon</Link>.
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Support email"><input value={s.supportEmail} onChange={(e) => setS({ ...s, supportEmail: e.target.value })} className="field" /></Field>
              <Field label="Support phone"><input value={s.supportPhone} onChange={(e) => setS({ ...s, supportPhone: e.target.value })} className="field" /></Field>
              <Field label="Store Instagram"><input value={s.instagram} onChange={(e) => setS({ ...s, instagram: e.target.value })} className="field" placeholder="@vedicvisastore or profile link" /></Field>
            </div>
            <Field label="Creator’s Instagram" hint="Shown as “Meet the creator”. Leave empty to hide."><input value={s.creatorInstagram} onChange={(e) => setS({ ...s, creatorInstagram: e.target.value })} className="field" placeholder="@vedicvisa or profile link" /></Field>
            <Field label="YouTube" hint="Channel link or @handle"><input value={s.youtube} onChange={(e) => setS({ ...s, youtube: e.target.value })} className="field" placeholder="https://www.youtube.com/@vedicvisa" /></Field>
            <div className="flex items-start justify-between gap-4 rounded-xl border border-line p-4">
              <span>
                <span className="block font-semibold">Store Helper Chat</span>
                <span className="block text-sm text-ink-soft">The round helper in the bottom corner of the store: gift ideas, order tracking and help. Turn it off to hide it everywhere.</span>
              </span>
              <Toggle checked={s.assistant ?? true} onChange={(on) => setS({ ...s, assistant: on })} label={(s.assistant ?? true) ? "On" : "Off"} />
            </div>
            <div className="flex items-start justify-between gap-4 rounded-xl border border-line p-4">
              <span>
                <span className="block font-semibold">Show Offers and Discounts</span>
                <span className="block text-sm text-ink-soft">Sales, struck-out MRP and “% off” tags, “Ends in” timers, the Deals page, coupon codes, cart offers and “You save” lines. Turn it off and shoppers see plain prices only, and no sale, coupon or cart offer is applied at checkout. Your offers stay saved.</span>
              </span>
              <Toggle checked={s.promotions ?? true} onChange={(on) => setS({ ...s, promotions: on })} label={(s.promotions ?? true) ? "On" : "Off"} />
            </div>
            <Field label="Ticket copies go to" hint="One email an hour at most, only when there are new support messages. Leave empty to send no copies.">
              <input type="email" value={s.ticketCopyEmail ?? ""} onChange={(e) => setS({ ...s, ticketCopyEmail: e.target.value.trim() })} className="field" placeholder="support@vedicvisa.com" />
            </Field>
            <Field label="Event enquiry alerts go to" hint="One private email per new event enquiry, with every detail. Leave empty to use the ticket-copy address above.">
              <input type="email" value={s.eventAlertEmail ?? ""} onChange={(e) => setS({ ...s, eventAlertEmail: e.target.value.trim() })} className="field" placeholder={s.ticketCopyEmail || "support@vedicvisa.com"} />
            </Field>
            <Field label="Privacy and complaints email" hint="Shown in privacy notices (for example under the event enquiry form) for questions, deletion requests and complaints about personal data. Leave empty to use the support email.">
              <input type="email" value={s.privacyEmail ?? ""} onChange={(e) => setS({ ...s, privacyEmail: e.target.value.trim() })} className="field" placeholder="privacy@vedicvisa.com" />
            </Field>
          </Card>
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="font-sans text-lg font-bold">Invoices and Shipping Labels</h2>
              <p className="mt-1 text-sm text-ink-soft">Printed at the top of every invoice and as the sender on shipping labels. The support email above is printed too.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Seller name" hint="As on invoices and the label's return address. Until the business is registered, use your own name, e.g. Paawan Sharma (VedicVisa)."><input value={s.businessName} onChange={(e) => setS({ ...s, businessName: e.target.value })} className="field" placeholder="Paawan Sharma (VedicVisa)" /></Field>
              <Field label="GST number" hint="Leave empty if you're not registered. With it, invoices say “Tax Invoice”.">
                <input value={s.gstin} onChange={(e) => setS({ ...s, gstin: e.target.value.toUpperCase() })} className="field font-mono" maxLength={15} placeholder="07ABCDE1234F1Z5" />
              </Field>
            </div>
            <Field label="Sender phone" hint="Printed on invoices and shipping labels. India Post asks for the sender's mobile number.">
              <input value={s.businessPhone} onChange={(e) => setS({ ...s, businessPhone: e.target.value })} className="field" inputMode="tel" maxLength={20} placeholder="+91 00000 00000" />
            </Field>
            <Field label="Return address" hint="Where undelivered parcels come back to. Put each line on its own line, with the pincode.">
              <textarea value={s.businessAddress} onChange={(e) => setS({ ...s, businessAddress: e.target.value })} className="field min-h-24" rows={4} placeholder={"Shop 12, Gali No. 4, Laxmi Nagar\nNew Delhi, Delhi 110092"} />
            </Field>
          </Card>
          <Button disabled={save.isPending}>{save.isPending && <Spinner />} Save settings</Button>
        </form>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-sans text-lg font-bold">Connections</h2>
            <ul className="mt-3 space-y-3">
              {integ.map((i) => (
                <li key={i.label} className="flex gap-3 text-sm">
                  <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${i.ok ? "bg-mor text-white" : "bg-line text-ink-mute"}`}>{i.ok ? <Check className="size-3" /> : <X className="size-3" />}</span>
                  <div>
                    <p className="font-bold">{i.label}</p>
                    {!i.ok && <p className="text-ink-soft">{i.fix}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <h2 className="font-sans text-lg font-bold">Courier webhook</h2>
            <p className="mt-1 text-sm text-ink-soft">For later, if you add Shiprocket or another courier. Point its webhook to:</p>
            <code className="mt-2 block rounded-lg bg-sky px-3 py-2 text-xs break-all">{origin}/api/webhooks/shipping/shiprocket</code>
            <p className="mt-2 text-xs text-ink-mute">Send the secret in an <code>x-webhook-secret</code> header. Updates match orders by order number or AWB and appear on the customer's timeline.</p>
            <h3 className="mt-4 text-sm font-bold">Recent webhook calls</h3>
            {hooks.data?.length ? (
              <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-xs">
                {hooks.data.map((h) => (
                  <li key={h.id} className="flex justify-between gap-2 border-b border-line py-1">
                    <span>{h.provider}: {h.eventType || "event"}</span>
                    <span className={h.error ? "text-gulal" : "text-ink-mute"}>{h.error ?? formatDate(h.receivedAt, true)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs text-ink-mute">None received yet.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
