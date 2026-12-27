import { useGstRate } from "@/hooks/useGstRate";

/** " + 18% GST" next to a price, or nothing while the team has GST turned off. */
export default function GstNote() {
  const rate = useGstRate();
  return rate ? <> + {rate}% GST</> : null;
}
