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
  const INK = rgb(0.13, 0.13, 0.13), MUTED = rgb(0.33, 0.36, 0.4), GREEN = rgb(0.26, 0.54, 0.26), RED = rgb(0.84, 0.24, 0.22), LINE = rgb(0.85, 0.85, 0.85);
  const LEFT = 40, RIGHT = 555;
  const write = (text: string, x: number, y: number, o: { size?: number; font?: PDFFont; color?: typeof INK; right?: boolean } = {}) => {
    const { size = 10, font = normal, color = INK, right } = o;
    const t = plain(text);
    page.drawText(t, { x: right ? x - font.widthOfTextAtSize(t, size) : x, y, size, font, color });
  };
  const rule = (y: number) => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.8, color: LINE });
  const day = inv.issued_on.slice(0, 10).split("-").reverse().join("-");
  const taxed = inv.gst_rate > 0;
  const total = inv.taxable + 2 * inv.half_gst;

  // The company letterhead: the faint logo behind, then the header.
  const behind = (path: string, color: typeof INK) => page.drawSvgPath(path, { x: 0, y: 842, scale: 0.601, color });
  page.drawCircle({ x: 336, y: 484, size: 42.5, color: rgb(0.99, 0.95, 0.95) });
  for (const [x1, x2, top] of [[327, 664, 694], [324, 664, 798], [367, 603, 899]]) {
    const low = top + 73;
    behind(`M${x1} ${low - 7} C${x1 + 4} ${low - 45} ${x1 + 34} ${top} ${x1 + 70} ${top} L${x2 - 5} ${top} Q${x2 + 1} ${top} ${x2} ${top + 7} C${x2 - 5} ${top + 45} ${x2 - 32} ${low} ${x2 - 67} ${low} L${x1 + 5} ${low} Q${x1 - 1} ${low} ${x1} ${low - 7} Z`, rgb(0.95, 0.975, 0.95));
  }
  page.drawImage(logo, { x: LEFT, y: 742, width: 202, height: 55.2 });
  page.drawLine({ start: { x: 262, y: 746 }, end: { x: 262, y: 793 }, thickness: 0.8, color: rgb(0.7, 0.7, 0.7) });
  const [first, ...others] = plain(inv.seller.name).split(" ");
  const rest = others.length ? ` ${others.join(" ")}` : "";
  const nameSize = Math.min(24, 277 / bold.widthOfTextAtSize(first + rest, 1));
  const nameX = RIGHT - bold.widthOfTextAtSize(first + rest, nameSize);
  write(first, nameX, 762, { size: nameSize, font: bold });
  if (rest) page.drawText(rest, { x: nameX + bold.widthOfTextAtSize(first, nameSize), y: 762, size: nameSize, font: bold, color: GREEN });
  page.drawRectangle({ x: LEFT, y: 725, width: RIGHT - LEFT, height: 3, color: GREEN });
  page.drawRectangle({ x: LEFT, y: 720.6, width: RIGHT - LEFT, height: 1.2, color: RED });

  let y = 704;
  const contact = (name: string, value: string, x = LEFT) => {
    write(name, x, y, { font: bold, color: GREEN });
    const from = x + bold.widthOfTextAtSize(name, 10) + 5;
    for (const [i, line] of wrap(value.replace(/\n/g, " "), normal, 10, RIGHT - from).entries()) {
      if (i) y -= 14;
      write(line, from, y);
    }
  };
  contact("Address:", inv.seller.address);
  y -= 16;
  if (inv.seller.gstin) { contact("GSTIN:", inv.seller.gstin); y -= 16; }
  contact("Cell:", "+91 91087 21342");
  contact("Web:", "www.zypdrive.com", 210);
  contact("Email:", "contact@zypdrive.com", 415);

  y -= 40;
  write(taxed ? "TAX INVOICE" : "INVOICE", LEFT, y, { size: 18, font: bold });
  let right = y + 4;
  for (const [name, value] of [["Invoice number", inv.number], ["Date", day], ["Place of supply", "Karnataka (29)"]]) {
    write(name, 370, right, { color: MUTED });
    write(value, RIGHT, right, { right: true, font: name === "Invoice number" ? bold : normal });
    right -= 16;
  }

  y = right - 2;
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
  write("This is a computer-generated invoice.", (595 - normal.widthOfTextAtSize("This is a computer-generated invoice.", 9)) / 2, 48, { size: 9, color: MUTED });
  write("www.zypdrive.com", (595 - normal.widthOfTextAtSize("www.zypdrive.com", 9)) / 2, 32, { size: 9, color: MUTED });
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
