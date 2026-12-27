import { defineTool } from "@lovable.dev/mcp-js";

export default defineTool({
  name: "list_pricing_plans",
  title: "List pricing plans",
  description:
    "List Zypdrive electric scooter subscription plans available in Udupi, Manipal and Bengaluru, including monthly price, eligibility and refundable deposit.",
  inputSchema: {},
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: () => {
    const plans = [
      {
        id: "corporate",
        name: "Corporate",
        price_inr: 6000,
        billing_cycle: "month",
        unlimited_km: true,
        refundable_deposit_inr: 2000,
        deposit_note: "refunded on return, subject to the condition of the vehicle",
        eligibility: "Corporate employees with a confirmed work email and a valid company ID",
      },
      {
        id: "gig",
        name: "Gig Rider",
        price_inr: 7500,
        billing_cycle: "month",
        unlimited_km: true,
        refundable_deposit_inr: 3000,
        deposit_note: "refunded on return, subject to the condition of the vehicle",
        eligibility: "Delivery and gig workers",
      },
    ];
    return {
      content: [{ type: "text", text: JSON.stringify(plans, null, 2) }],
      structuredContent: { plans },
    };
  },
});
