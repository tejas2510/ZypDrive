import { defineTool } from "@lovable.dev/mcp-js";

const FAQS = [
  { q: "Is there any downpayment?", a: "No. Just a refundable deposit (₹2,000 Corporate, ₹3,000 Gig Rider, subject to the condition of the vehicle) plus monthly rental in advance." },
  { q: "What plans do you offer?", a: "Corporate ₹6,000/month, for corporate employees with a valid company ID, and Gig Rider ₹7,500/month, for delivery and gig workers. Both include unlimited km." },
  { q: "Is there a kilometre limit?", a: "No. Both plans include unlimited km, with no extra-km charges." },
  { q: "Can I share the scooter?", a: "Yes, double-ride is fully supported with a single pillion (helmet mandatory)." },
  { q: "How long is the rental agreement?", a: "12 months. Renewals continue at the prevailing rental or as decided by the management; there is no renewal fee." },
  { q: "How do I charge?", a: "Plug into a regular 220V home socket. Full charge takes 3–4 hours and costs roughly ₹8–10/day. Range is 70+ km per charge." },
  { q: "Is service included?", a: "Routine service is free for the first 12 months on the Corporate plan; from the 2nd year, 50% discount on actual service charges. On the Gig Rider plan, all maintenance and routine service are free." },
  { q: "Do I need a Driving Licence?", a: "Yes. A valid Driving Licence and government ID (Aadhaar) are required. Scooters are RTO registered; always carry your insurance copy and wear a helmet." },
  { q: "Where do you operate?", a: "Udupi, Manipal and Bengaluru, Karnataka." },
  { q: "How do I cancel?", a: "Give 15 days written notice. The deposit is refunded on return, subject to the condition of the vehicle." },
];

export default defineTool({
  name: "list_faqs",
  title: "List FAQs",
  description: "List frequently asked questions about Zypdrive e-scooter subscriptions and policies.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: () => ({
    content: [{ type: "text", text: JSON.stringify(FAQS, null, 2) }],
    structuredContent: { faqs: FAQS },
  }),
});
