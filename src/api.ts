import { createClient } from "@supabase/supabase-js";
import type { Row, Snapshot } from "./model";
const url = import.meta.env.VITE_SUPABASE_URL;
export const cloud = url
  ? createClient(url, import.meta.env.VITE_SUPABASE_ANON_KEY)
  : null;
async function rpc(name: string, args: Record<string, unknown> = {}) {
  if (cloud) {
    const { data, error } = await cloud.rpc(name, args);
    if (error) throw Error(error.message);
    return data;
  }
  const response = await fetch("/api/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.message);
  return data;
}
export const read = (): Promise<Snapshot> => rpc("df_read");
export const save = (row: Row, archive = false, block?: Row) =>
  rpc("df_write", {
    ops: [
      { id: row.id, expected: row.revision, data: archive ? null : row.data },
      ...(block ? [{ id: block.id, expected: 0, data: block.data }] : []),
    ],
  });
export const batch = (changes: { row: Row; archive?: boolean }[]) =>
  rpc("df_write", {
    ops: changes.map(({ row, archive }) => ({
      id: row.id,
      expected: row.revision,
      data: archive ? null : row.data,
    })),
  });
export const undo = (id: number) => rpc("df_write", { ops: [], undo_id: id });
