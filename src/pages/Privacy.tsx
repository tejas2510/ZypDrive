/** @jsxImportSource react */
// The legal text stays in English, so it skips our translating JSX.

import LegalPage from "@/components/LegalPage";

const LIST = "list-disc pl-5 space-y-1";
const LINK = "text-primary hover:underline";

const sections = [
  {
    title: "1. Who we are",
    body: (
      <p>
        ZYPDRIVE E-MOBILITY ("Zypdrive") rents out electric scooters in Udupi, Manipal and Bengaluru. We decide how the
        information described here is used, and we are responsible for it.
      </p>
    ),
  },
  {
    title: "2. What we collect",
    body: (
      <ul className={LIST}>
        <li>Your email address, password (stored scrambled, so we cannot read it) and phone number</li>
        <li>An emergency contact's name and phone number. Please ask them before you give us their details</li>
        <li>
          Your ID check: photos of your Aadhaar, and your driving licence if you have one, a selfie or short video, the details read from them,
          and information about the device and internet connection you used
        </li>
        <li>Your work proof, such as a company ID, and proof of address if we need it</li>
        <li>What you paid, when, how, and the payment ID. We do not ask for your UPI PIN, card or bank password</li>
        <li>Photos of the scooter at handover and copies of the papers you sign</li>
        <li>Messages you send us</li>
        <li>The location of the scooter. Our scooters carry a GPS tracker</li>
      </ul>
    ),
  },
  {
    title: "3. Why we use it",
    body: (
      <ul className={LIST}>
        <li>To check who you are, and that you may ride the scooter</li>
        <li>To run your subscription: payments, handover, service, support and return</li>
        <li>To protect the scooter, and to help you after an accident, breakdown or theft</li>
        <li>To meet our legal duties, for example for tax, insurance or a police request</li>
      </ul>
    ),
  },
  {
    title: "4. Aadhaar",
    body: (
      <p>
        Your Aadhaar is used only to confirm who you are. We keep only the last 4 digits of the number in our records. Please
        never send us your Aadhaar by email, WhatsApp or as a file upload.
      </p>
    ),
  },
  {
    title: "5. Who else handles it",
    body: (
      <>
        <p>We do not sell your information. These companies handle it for us:</p>
        <ul className={LIST}>
          <li>Didit, which runs the online ID check and holds the photos and video from it</li>
          <li>Cashfree Payments, which takes your payment when you pay online. We give it your email address and phone number</li>
          <li>Oracle Cloud, which hosts our database and your files in Mumbai</li>
          <li>Vercel, which hosts this website</li>
          <li>Google, which supplies its fonts, and signs you in if you choose "Continue with Google"</li>
          <li>Cloudflare, which checks that our forms are sent by people and not robots</li>
          <li>Resend, which sends our emails</li>
        </ul>
        <p>
          Some of them may handle information outside India. We may also share what is needed with our insurer, a service
          partner, a court or the police.
        </p>
      </>
    ),
  },
  {
    title: "6. How long we keep it",
    body: (
      <p>
        We keep your information while you have an account or a scooter with us, and after that only as long as we need it for
        tax, insurance, a dispute or another legal duty. You can delete your account from your account page before you have
        paid us, or ask us to delete the rest at any time.
      </p>
    ),
  },
  {
    title: "7. How we protect it",
    body: (
      <p>
        The website uses a secure connection. Your documents are private, and open only through links that stop working after a
        short time. Our team needs a password and a code from a phone to see them, and we keep a record of who opened what.
      </p>
    ),
  },
  {
    title: "8. Your choices",
    body: (
      <>
        <p>You can ask us to:</p>
        <ul className={LIST}>
          <li>show you the information we hold about you</li>
          <li>correct it, or delete what we no longer need</li>
          <li>stop using it. We may then be unable to rent you a scooter</li>
        </ul>
        <p>
          Write to <a className={LINK} href="mailto:contact@zypdrive.com">contact@zypdrive.com</a> from the email address on
          your account. If you are not happy with our answer, you can complain to the Data Protection Board of India.
        </p>
      </>
    ),
  },
  {
    title: "9. Cookies and tracking",
    body: (
      <p>
        We do not use advertising or tracking cookies. Your browser only stores what keeps you signed in.
      </p>
    ),
  },
  {
    title: "10. Children",
    body: <p>Our service is only for people aged 18 or over.</p>,
  },
  {
    title: "11. Questions and complaints",
    body: (
      <p>
        Email <a className={LINK} href="mailto:contact@zypdrive.com">contact@zypdrive.com</a> or call{" "}
        <a className={LINK} href="tel:+919108721342">+91 91087 21342</a>. If we change this policy, we will update this page.
      </p>
    ),
  },
];

export default function Privacy() {
  return (
    <LegalPage
      title={<>Privacy <span className="text-gradient">Policy</span></>}
      intro="What we collect about you, why, and what you can ask us to do with it."
      sections={sections}
    />
  );
}
