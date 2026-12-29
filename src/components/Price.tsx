import { usePrices } from "@/hooks/usePrices";

/** The rent or the fee inside the legal pages, for example ₹5,800. */
export default function Price({ of }: { of: "price" | "fee" }) {
  return <>₹{usePrices()[of]}</>;
}
