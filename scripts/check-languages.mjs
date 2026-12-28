// Lists the text riders can see that has no Kannada or Hindi yet. Run it with `npm run check:languages`.
// The team's pages and the legal pages stay in English, so they are left out.
import ts from "typescript";
import { readdirSync, readFileSync } from "node:fs";

const SKIP = /^(components\/(ui|admin)\/|integrations\/|i18n\/|pages\/(Admin|Index|Terms|Privacy|Refunds)\.|components\/(KycReport|ThemeProvider)\.)/;
// Names, codes and messages only developers see.
const SAME = /^(In Review|Not Started|In Progress|Awaiting User|Kyc Expired|Resubmitted|Abandoned|Zypdrive( Logo)?|Tejas|UPI|[CS]GST|% GST|Instagram|Facebook|X \(Twitter\)|CarePlus Clinics|Language .*|contact@.*|.*failed( to load)?|.* form error:|404 Error.*|Functions|Returns|(Asha Patel|Nagma Khan|Kavya Sharma|Sunita Reddy|Priya Gupta|Meera Singh|Rajni Verma|Pooja Agarwal))$/;
// In DocumentsCard, the words the team sees when filling in for a rider.
const TEAM = /^(Fill in for this rider|Which plan do they want\?|Corporate: works at|Gig Rider: does|Rider's phone|They live at|Ask the rider before)/;

const words = Object.fromEntries(["kn", "hi"].map((l) => [l, JSON.parse(readFileSync(`src/i18n/${l}.json`, "utf8"))]));

/** Text between tags, joined the way React joins it. */
const joined = (text) => text.split(/\r?\n/).map((l, i, all) => (i ? l.trimStart() : l)[i < all.length - 1 ? "trimEnd" : "toString"]()).filter(Boolean).join(" ")
  .replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"');

let missing = 0;
for (const file of readdirSync("src", { recursive: true }).filter((f) => /\.tsx?$/.test(f) && !SKIP.test(f))) {
  const source = ts.createSourceFile(file, readFileSync(`src/${file}`, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const check = (text) => {
    const s = text.trim();
    if (!/[A-Za-z]{2}/.test(s) || SAME.test(s) || TEAM.test(s)) return;
    const without = Object.keys(words).filter((l) => !(text in words[l]) && !(s in words[l]));
    if (!without.length) return;
    missing++;
    console.log(`${file}: no ${without.join(" or ")}: ${s}`);
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isJsxText(node)) check(joined(node.text));
    // Other text in the code counts when it reads like a sentence or a label.
    if (ts.isStringLiteral(node) && /^[^a-z\s.#/@(\[*&:<%-]/.test(node.text) && (/ /.test(node.text) || /^[A-Z][a-z]+[….]?$/.test(node.text)) && !/^(M|L|C)\d/.test(node.text)) check(node.text);
    if (ts.isCallExpression(node) && node.expression.getText() === "t" && ts.isStringLiteral(node.arguments[0])) check(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  visit(source);
}
console.log(missing ? `${missing} to translate.` : "Everything is translated.");
process.exitCode = missing ? 1 : 0;
