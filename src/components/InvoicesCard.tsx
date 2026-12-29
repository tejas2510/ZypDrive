import { t } from "@/i18n";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { day, rupees, savePdf } from "@/lib/payments";

type Invoice = { id: string; number: string; issued_on: string; total: number };

/** A rider's own invoices. Shows nothing until there is one. A new `version` loads them again. */
export default function InvoicesCard({ version }: { version: string }) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [busy, setBusy] = useState<string>();

  useEffect(() => {
    supabase.rpc("my_invoices").then(({ data, error }) => {
      if (error) console.error("invoices failed to load", error);
      else setInvoices(data);
    });
  }, [version]);

  async function download(id: string) {
    setBusy(id);
    const { data, error } = await supabase.functions.invoke<{ name: string; pdf: string }>("documents", { body: { action: "view_invoice", id } });
    if (error || !data) toast({ title: "That didn't work", description: "We couldn't open your invoice. Please try again in a minute.", variant: "destructive" });
    else savePdf(data);
    setBusy(undefined);
  }

  if (invoices.length === 0) return null;

  return (
    <Card className="mt-6 p-5 md:p-6 space-y-3">
      <h2 className="font-heading text-xl">Your invoices</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-0">Invoice</TableHead>
            <TableHead className="text-right">Amount</TableHead>
            <TableHead className="w-12 px-0"><span className="sr-only">Download</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((i) => (
            <TableRow key={i.id}>
              <TableCell className="px-0">
                <div className="font-medium">{i.number}</div>
                <div className="text-xs text-muted-foreground">{day(i.issued_on)}</div>
              </TableCell>
              <TableCell className="text-right tabular-nums">{rupees(i.total)}</TableCell>
              <TableCell className="px-0 text-right">
                <Button variant="outline" size="icon" aria-label={t("Download invoice {number}", { number: i.number })} disabled={busy === i.id} onClick={() => void download(i.id)}>
                  <Download aria-hidden />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
