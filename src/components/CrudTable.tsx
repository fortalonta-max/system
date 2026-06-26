import { Card, CardContent } from "@/components/ui/card";
import type { ReactNode } from "react";

export function CrudTable<T>({
  rows, columns, empty,
}: {
  rows: T[];
  columns: { key: string; header: string; cell: (r: T) => ReactNode; align?: "end" | "start" }[];
  empty: string;
}) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs uppercase">
              <tr>{columns.map(c => (
                <th key={c.key} className={`px-4 py-2.5 font-medium text-${c.align ?? "start"}`}>{c.header}</th>
              ))}</tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r, i) => (
                <tr key={i} className="hover:bg-muted/30">
                  {columns.map(c => (
                    <td key={c.key} className={`px-4 py-2.5 text-${c.align ?? "start"}`}>{c.cell(r)}</td>
                  ))}
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={columns.length} className="text-center py-10 text-sm text-muted-foreground">{empty}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
