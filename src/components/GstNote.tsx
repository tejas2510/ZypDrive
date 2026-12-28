import { Link } from "react-router-dom";
import { useGstRate } from "@/hooks/useGstRate";

/** A "*" next to a price that opens the GST line in our terms, or nothing while the team has GST turned off. */
export default function GstNote() {
  return useGstRate() ? <Link to="/terms#gst" aria-label="GST is extra. See our terms" className="px-0.5 hover:text-primary">*</Link> : null;
}
