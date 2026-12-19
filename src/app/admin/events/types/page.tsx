"use client";
/** Event Types: the kinds of event shoppers can pick on /events and in the enquiry form. Rename, describe, hide, reorder, add. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus } from "lucide-react";
import { useState } from "react";
import { PageLoader } from "@/components/ui";
import { useTRPC } from "@/lib/trpc/client";
import { cn } from "@/lib/utils";
import { Card, Field, PageHeader, useToast } from "../../_ui";
import { EventsNav } from "../_shared";

type T = { id?: number; name: string; description: string; visible: boolean };

export default function EventTypesPage() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, error } = useQuery(trpc.eventsAdmin.types.queryOptions());
  const [edit, setEdit] = useState<T | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: trpc.eventsAdmin.types.queryKey() });
  const save = useMutation(trpc.eventsAdmin.saveType.mutationOptions({ onSuccess: () => (toast("Saved"), setEdit(null), refresh()), onError: (e) => toast(e.message, "error") }));
  const order = useMutation(trpc.eventsAdmin.orderTypes.mutationOptions({ onSuccess: refresh, onError: (e) => toast(e.message, "error") }));
  if (error) return <p className="text-ink-soft">{error.message}</p>;
  if (!data) return <PageLoader />;
  const move = (i: number, by: number) => {
    const ids = data.map((t) => t.id);
    const j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    order.mutate({ ids });
  };

  return (
    <>
      <PageHeader
        title="Event Types"
        description="The kinds of event shoppers can choose. Old enquiries keep the name they picked, so renaming is safe."
        actions={
          <button type="button" onClick={() => setEdit({ name: "", description: "", visible: true })} className="vv-btn vv-btn-primary inline-flex h-10 items-center gap-2 rounded-[var(--radius-button)] px-4 text-sm font-semibold">
            <Plus className="size-4" aria-hidden /> Add a Type
          </button>
        }
      />
      <EventsNav />
      <div className="max-w-3xl space-y-4">
        {edit && !edit.id && <Editor value={edit} onChange={setEdit} onCancel={() => setEdit(null)} onSave={() => save.mutate(edit)} busy={save.isPending} />}
        <Card className="divide-y divide-line overflow-hidden">
          {data.map((t, i) =>
            edit?.id === t.id ? (
              <div key={t.id} className="p-3">
                <Editor value={edit} onChange={setEdit} onCancel={() => setEdit(null)} onSave={() => save.mutate(edit)} busy={save.isPending} />
              </div>
            ) : (
              <div key={t.id} className={cn("flex items-center gap-3 px-4 py-3", !t.visible && "bg-paper-2/60")}>
                <div className="flex flex-col">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || order.isPending} className="p-1 text-ink-mute hover:text-ink disabled:opacity-30" aria-label={`Move ${t.name} up`}>
                    <ArrowUp className="size-4" aria-hidden />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === data.length - 1 || order.isPending} className="p-1 text-ink-mute hover:text-ink disabled:opacity-30" aria-label={`Move ${t.name} down`}>
                    <ArrowDown className="size-4" aria-hidden />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <p className={cn("font-semibold", !t.visible && "text-ink-soft")}>
                    {t.name} {!t.visible && <span className="ml-1 rounded-full bg-paper-2 px-2 py-0.5 text-xs font-bold text-ink-soft">Hidden</span>}
                  </p>
                  {t.description && <p className="line-clamp-2 text-sm text-ink-soft">{t.description}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => save.mutate({ id: t.id, name: t.name, description: t.description ?? "", visible: !t.visible })}
                  className="p-2 text-ink-soft hover:text-ink"
                  aria-label={t.visible ? `Hide ${t.name}` : `Show ${t.name}`}
                >
                  {t.visible ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
                </button>
                <button type="button" onClick={() => setEdit({ id: t.id, name: t.name, description: t.description ?? "", visible: t.visible })} className="text-sm font-semibold text-royal hover:underline">
                  Edit
                </button>
              </div>
            ),
          )}
        </Card>
      </div>
    </>
  );
}

function Editor({ value, onChange, onSave, onCancel, busy }: { value: T; onChange: (t: T) => void; onSave: () => void; onCancel: () => void; busy: boolean }) {
  return (
    <Card className="space-y-3 p-4">
      <Field label="Name">
        <input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} maxLength={60} className="field" autoFocus />
      </Field>
      <Field label="Short description" hint="Shown under the name on the events page.">
        <textarea value={value.description} onChange={(e) => onChange({ ...value, description: e.target.value })} maxLength={400} rows={2} className="field" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={value.visible} onChange={(e) => onChange({ ...value, visible: e.target.checked })} className="size-4" /> Show to shoppers
      </label>
      <div className="flex gap-2">
        <button type="button" disabled={value.name.trim().length < 2 || busy} onClick={onSave} className="vv-btn vv-btn-primary h-10 rounded-[var(--radius-button)] px-4 text-sm font-semibold disabled:opacity-50">
          {busy ? "Saving…" : value.id ? "Save" : "Add Type"}
        </button>
        <button type="button" onClick={onCancel} className="h-10 px-3 text-sm font-semibold text-ink-soft">
          Cancel
        </button>
      </div>
    </Card>
  );
}
