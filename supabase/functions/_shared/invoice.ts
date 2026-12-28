import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "https://esm.sh/pdf-lib@1.17.1";
import { LOGO_PNG_BASE64 } from "./logo.ts";

export type Invoice = {
  number: string;
  issued_on: string;
  taxable: number;
  gst_rate: number;
  half_gst: number;
  deposit: number;
  purpose: string;
  cancelled_at: string | null;
  seller: { name: string; address: string; gstin: string | null; sac: string };
  buyer: { name: string; email: string; phone: string | null; plan: string | null };
};
export type InvoiceFile = { name: string; pdf: string };

// The built-in PDF fonts have no rupee sign and only Latin letters.
const money = (n: number) => `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (s: string) => s.normalize("NFKD").replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E\n]/g, "");

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  return plain(text).split("\n").flatMap((line) => {
    const out = [""];
    for (const word of line.split(/\s+/)) {
      const longer = out[out.length - 1] ? `${out[out.length - 1]} ${word}` : word;
      if (font.widthOfTextAtSize(longer, size) <= width) out[out.length - 1] = longer;
      else out.push(word);
    }
    return out.filter(Boolean);
  });
}

/** The PDF, as base64. */
export async function invoicePdf(inv: Invoice): Promise<string> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]); // A4
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(LOGO_PNG_BASE64);
  const INK = rgb(0.04, 0.07, 0.13), MUTED = rgb(0.31, 0.36, 0.43), GREEN = rgb(0.09, 0.47, 0.37), LINE = rgb(0.88, 0.86, 0.83);
  const LEFT = 48, RIGHT = 547;
  const write = (text: string, x: number, y: number, o: { size?: number; font?: PDFFont; color?: typeof INK; right?: boolean } = {}) => {
    const { size = 10, font = normal, color = INK, right } = o;
    const t = plain(text);
    page.drawText(t, { x: right ? x - font.widthOfTextAtSize(t, size) : x, y, size, font, color });
  };
  const rule = (y: number) => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.8, color: LINE });
  const day = inv.issued_on.slice(0, 10).split("-").reverse().join("-");
  const taxed = inv.gst_rate > 0;
  const total = inv.taxable + 2 * inv.half_gst;

  page.drawRectangle({ x: 0, y: 834, width: 595, height: 8, color: GREEN });
  page.drawImage(logo, { x: LEFT, y: 768, width: 132, height: 36 });
  write(taxed ? "TAX INVOICE" : "INVOICE", RIGHT, 784, { size: 18, font: bold, right: true });

  let y = 736;
  for (const [i, line] of wrap(inv.seller.name, bold, 12, 270).entries()) write(line, LEFT, y - i * 15, { size: 12, font: bold });
  write("Invoice number", 360, y, { color: MUTED });
  write(inv.number, RIGHT, y, { font: bold, right: true });
  write("Date", 360, y - 16, { color: MUTED });
  write(day, RIGHT, y - 16, { right: true });
  write("Place of supply", 360, y - 32, { color: MUTED });
  write("Karnataka (29)", RIGHT, y - 32, { right: true });
  y -= wrap(inv.seller.name, bold, 12, 270).length * 15 + 2;
  for (const line of wrap(inv.seller.address, normal, 10, 270)) { write(line, LEFT, y, { color: MUTED }); y -= 14; }
  if (inv.seller.gstin) { write(`GSTIN: ${inv.seller.gstin}`, LEFT, y); y -= 14; }

  y = Math.min(y, 690) - 14;
  rule(y);
  y -= 20;
  write("Bill to", LEFT, y, { color: MUTED });
  y -= 16;
  for (const line of wrap(inv.buyer.name, bold, 11, 480)) { write(line, LEFT, y, { size: 11, font: bold }); y -= 14; }
  write([inv.buyer.email, inv.buyer.phone].filter(Boolean).join("   "), LEFT, y, { color: MUTED });

  y -= 34;
  page.drawRectangle({ x: LEFT, y: y - 8, width: RIGHT - LEFT, height: 24, color: rgb(0.96, 0.95, 0.93) });
  write("Description", LEFT + 10, y, { font: bold });
  write("SAC", 350, y, { font: bold });
  write("Amount", RIGHT - 10, y, { font: bold, right: true });
  y -= 28;
  const plan = inv.buyer.plan === "gig" ? "Gig Rider plan" : "Corporate plan";
  write("Electric scooter rental", LEFT + 10, y);
  write(inv.seller.sac, 350, y);
  write(money(inv.taxable), RIGHT - 10, y, { right: true });
  y -= 14;
  write(`${plan}${inv.purpose === "first" ? ", first month" : ", monthly rent"}`, LEFT + 10, y, { size: 9, color: MUTED });
  y -= 16;
  rule(y);
  y -= 20;
  const sum = (name: string, amount: number, strong = false) => {
    const o = strong ? { size: 12, font: bold } : {};
    write(name, 330, y, { ...o, color: strong ? INK : MUTED });
    write(money(amount), RIGHT - 10, y, { ...o, right: true });
    y -= 18;
  };
  if (taxed) {
    sum("Taxable value", inv.taxable);
    sum(`CGST ${inv.gst_rate / 2}%`, inv.half_gst);
    sum(`SGST ${inv.gst_rate / 2}%`, inv.half_gst);
  }
  y -= 4;
  sum("Invoice total", total, true);

  if (inv.deposit > 0) {
    y -= 10;
    page.drawRectangle({ x: LEFT, y: y - 34, width: RIGHT - LEFT, height: 50, color: rgb(0.91, 0.96, 0.95) });
    write(`We also received your refundable deposit of ${money(inv.deposit)}. Total received: ${money(total + inv.deposit)}.`, LEFT + 10, y);
    write("The deposit is not part of this invoice and has no GST.", LEFT + 10, y - 18, { size: 9, color: MUTED });
    y -= 50;
  }

  y -= 24;
  if (inv.cancelled_at) write("CANCELLED", LEFT, y - 8, { size: 28, font: bold, color: rgb(0.8, 0.1, 0.1) });
  else write("Payment received. Thank you for riding with Zypdrive.", LEFT, y, { font: bold, color: GREEN });
  if (taxed) write("Tax payable on reverse charge: No", LEFT, y - 26, { size: 9, color: MUTED });
  rule(74);
  write("This is a computer-generated invoice.", LEFT, 56, { size: 9, color: MUTED });
  write("contact@zypdrive.com   +91 91087 21342   www.zypdrive.com", RIGHT, 56, { size: 9, color: MUTED, right: true });
  doc.setTitle(`Invoice ${inv.number}`);
  return await doc.saveAsBase64();
}

/** The PDF of one invoice, or null. Give `user_id` when a rider asks, so they only ever get their own. */
export async function findInvoice(db: SupabaseClient, id: string, user_id?: string): Promise<InvoiceFile | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  let query = db.from("invoices").select("*").eq("id", id);
  if (user_id) query = query.eq("user_id", user_id).is("cancelled_at", null);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const invoice = { ...data, taxable: Number(data.taxable), half_gst: Number(data.half_gst) } as Invoice;
  return { name: `Zypdrive invoice ${invoice.number.replaceAll("/", "-")}.pdf`, pdf: await invoicePdf(invoice) };
}

/** Makes the invoice for a payment if it should have one. The caller must have checked whose payment it is. */
export async function issueInvoice(db: SupabaseClient, paymentId: string): Promise<{ result: string; file: InvoiceFile | null }> {
  const { data, error } = await db.rpc("issue_invoice", { p_payment_id: paymentId });
  if (error) throw error;
  const { result, invoice_id } = data[0];
  return { result, file: invoice_id ? await findInvoice(db, invoice_id) : null };
}
