"use client";
/** "Duplicate": makes a hidden copy of a product or box (same photos, text, prices, contents) and opens it. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTRPC } from "@/lib/trpc/client";
import { useToast } from "./_ui";

export function useDuplicateProduct() {
  const trpc = useTRPC();
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  return useMutation(
    trpc.admin.duplicateProduct.mutationOptions({
      onSuccess: ({ id }) => {
        qc.invalidateQueries({ queryKey: trpc.admin.products.queryKey() });
        toast("Copy made. It stays hidden until you change it and choose who sees it.");
        router.push(`/admin/products/${id}`);
      },
      onError: (e) => toast(e.message, "error"),
    }),
  );
}
