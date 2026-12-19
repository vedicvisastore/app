"use client";
/**
 * Saved verses: logged-in readers keep them in their account (tRPC scripture.*), guests in localStorage.
 * On the first visit after logging in, verses saved on this device are moved into the account.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTRPC } from "@/lib/trpc/client";

const KEY = "vv-gita-saved";
export const LAST_KEY = "vv-gita-last";

const readLocal = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string" && /^\d{1,2}\.\d{1,2}$/.test(x)) : [];
  } catch {
    return [];
  }
};
const writeLocal = (refs: string[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(refs));
  } catch {
    /* private mode: nothing to keep */
  }
};
const parse = (r: string) => {
  const [chapter, verse] = r.split(".").map(Number);
  return { chapter, verse };
};
const order = (a: string, b: string) => {
  const x = parse(a), y = parse(b);
  return x.chapter - y.chapter || x.verse - y.verse;
};

export function useSavedVerses() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const me = useQuery(trpc.auth.me.queryOptions());
  const signedIn = !!me.data;
  const remote = useQuery({ ...trpc.scripture.bookmarks.queryOptions(), enabled: signedIn });
  const [local, setLocal] = useState<string[] | null>(null);
  useEffect(() => setLocal(readLocal()), []);

  const merge = useMutation(trpc.scripture.mergeBookmarks.mutationOptions());
  useEffect(() => {
    if (!signedIn || !local?.length || merge.isPending) return;
    merge.mutate(
      { refs: local.map(parse) },
      {
        onSuccess: (refs) => {
          writeLocal([]);
          setLocal([]);
          qc.setQueryData(trpc.scripture.bookmarks.queryKey(), refs);
        },
      },
    );
  }, [signedIn, local]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useMutation(trpc.scripture.setBookmark.mutationOptions());
  const refs = signedIn ? (remote.data ?? []) : (local ?? []);
  const ready = me.isFetched && (signedIn ? remote.isFetched : local !== null);

  const toggle = (ref: string) => {
    const saved = !refs.includes(ref);
    const next = (saved ? [...refs, ref] : refs.filter((r) => r !== ref)).sort(order);
    if (signedIn) {
      qc.setQueryData(trpc.scripture.bookmarks.queryKey(), next);
      set.mutate({ ...parse(ref), saved }, { onError: () => qc.invalidateQueries({ queryKey: trpc.scripture.bookmarks.queryKey() }) });
    } else {
      writeLocal(next);
      setLocal(next);
    }
    return saved;
  };
  return { refs, ready, toggle };
}
