import { Link } from "react-router-dom";
import LegalPage from "@/components/LegalPage";

const LINK = "text-primary hover:underline";

const sections = [
  {
    title: "1. If we cannot approve you",
    body: <p>You pay before our final check. If we cannot approve you after that, we refund everything you paid.</p>,
  },
  {
    title: "2. In the first 7 days",
    body: (
      <p>
        Return the scooter within 7 days of handover and we refund everything you paid, less the cost of any damage. You do not
        need to give notice or a reason.
      </p>
    ),
  },
  {
    title: "3. After 7 days",
    body: (
      <ul className="list-disc pl-5 space-y-1">
        <li>You can cancel at any time by giving us 15 days' written notice, by email or WhatsApp.</li>
        <li>Rent you have already paid for the current month is not refunded.</li>
        <li>GST is part of the rent, so it is refunded only when the rent is.</li>
      </ul>
    ),
  },
  {
    title: "4. Your deposit",
    body: (
      <p>
        We refund your deposit when you return the scooter, charger and papers. We first take off the cost of any damage or
        missing items, unpaid rent and traffic fines, and tell you what we took off and why. Normal wear is not damage.
      </p>
    ),
  },
  {
    title: "5. How you get your money",
    body: (
      <p>
        We send refunds by UPI or bank transfer, and email you when it is done. Your bank can take a few working days to show it.
      </p>
    ),
  },
  {
    title: "6. If you paid by mistake",
    body: (
      <p>
        If you paid twice or paid the wrong amount, send us the payment ID and we will return the extra money.
      </p>
    ),
  },
  {
    title: "7. How to cancel or ask for a refund",
    body: (
      <p>
        Email <a className={LINK} href="mailto:contact@zypdrive.com">contact@zypdrive.com</a> or call or WhatsApp{" "}
        <a className={LINK} href="tel:+919108721342">+91 91087 21342</a>. These rules are part of our{" "}
        <Link className={LINK} to="/terms">terms</Link>.
      </p>
    ),
  },
];

export default function Refunds() {
  return (
    <LegalPage
      title={<>Refunds &amp; <span className="text-gradient">Cancellation</span></>}
      intro="When you get your money back, and how to cancel."
      sections={sections}
    />
  );
}
