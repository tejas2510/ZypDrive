import { useState } from "react";
import { call } from "@/components/admin/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { day, rupees, savePdf } from "@/lib/payments";
import { cn } from "@/lib/utils";

export type InvoiceLine = {
  id: string;
  number: string;
  issued_on: string;
  taxable: number;
  half_gst: number;
  buyer: { name: string; email: string };
  cancelled_at: string | null;
};

/** Every invoice, newest first. Cancelled ones stay, because their numbers cannot be used again. */
export default function Invoices({ invoices, ready }: { invoices: InvoiceLine[]; ready: boolean }) {
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string>();
  const q = search.trim().toLowerCase();
  const shown = invoices.filter((i) => `${i.number} ${i.buyer.name} ${i.buyer.email}`.toLowerCase().includes(q));

  async function download(id: string) {
    setBusy(id);
    try {
      savePdf(await call<{ name: string; pdf: string }>({ action: "download_invoice", value: id }));
    } catch (e) {
      toast({ title: "That didn't work", description: (e as Error).message, variant: "destructive" });
    }
    setBusy(undefined);
  }

  return (
    <div className="space-y-4">
      {!ready && (
        <p className="rounded-md bg-warning/10 p-3 text-sm font-medium">
          Invoices are not being sent yet. Add your business details under Prices and payment first.
        </p>
      )}
      {invoices.length === 0 ? (
        <p className="text-sm text-muted-foreground">No invoices yet. One is made each time you confirm a full first payment or a monthly rent.</p>
      ) : (
        <>
          <Input aria-label="Search invoices" placeholder="Search by number, name or email" className="max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Rider</TableHead>
                <TableHead className="text-right">Rent</TableHead>
                <TableHead className="text-right">CGST</TableHead>
                <TableHead className="text-right">SGST</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((i) => (
                <TableRow key={i.id} className={cn(i.cancelled_at && "text-muted-foreground")}>
                  <TableCell className="whitespace-nowrap font-medium">
                    {i.number}
                    {i.cancelled_at && <div className="text-xs text-destructive">Cancelled</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{day(i.issued_on)}</TableCell>
                  <TableCell>
                    {i.buyer.name}
                    {i.buyer.name !== i.buyer.email && <div className="text-xs text-muted-foreground">{i.buyer.email}</div>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{rupees(i.taxable)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupees(i.half_gst)}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupees(i.half_gst)}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{rupees(i.taxable + 2 * i.half_gst)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" disabled={busy === i.id} onClick={() => void download(i.id)}>{busy === i.id ? "Opening…" : "Download"}</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </div>
  );
}
