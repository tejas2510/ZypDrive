import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useCaptcha } from "@/hooks/useCaptcha";

const contactSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(100),
    email: z
      .string()
      .trim()
      .max(255)
      .email("Enter a valid email")
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .max(20)
      .regex(/^[0-9+\-\s()]{7,20}$/, "Enter a valid phone number")
      .optional()
      .or(z.literal("")),
    message: z.string().trim().min(1, "Message cannot be empty").max(2000),
  })
  .refine((d) => !!d.email || !!d.phone, {
    message: "Please give us either an email or a phone number",
    path: ["email"],
  });

const Contact = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const { box: captchaBox, getToken } = useCaptcha();


  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsed = contactSchema.safeParse({ name, email, phone, message });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Please check your inputs");
      return;
    }

    setSubmitting(true);
    setSent(false);

    try {
      const { error } = await supabase.functions.invoke("contact", { body: { ...parsed.data, captcha: await getToken() } });

      if (error) throw error;

      toast.success("Message sent! We'll reply within 24 hours.");
      setName("");
      setEmail("");
      setPhone("");
      setMessage("");
      setSent(true);
    } catch (err) {
      console.error("Contact form error:", err);
      toast.error("Couldn't send right now. Please WhatsApp us or email contact@zypdrive.com.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="contact" className="py-14 md:py-20">
      <div className="container mx-auto px-4 max-w-3xl">
        <h2 className="font-heading text-3xl md:text-4xl text-center mb-8">Contact us</h2>
        <form onSubmit={onSubmit} className="grid gap-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
            </div>
            <div>
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={255} />
            </div>
          </div>
          <div>
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
            <p className="text-xs text-muted-foreground mt-1">Please give us either an email or a phone number so we can reply.</p>
          </div>
          <div>
            <Label htmlFor="message">Message</Label>
            <Textarea id="message" value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} required />
          </div>
          <div className="flex items-center justify-between gap-4">
            <p
              role={sent ? "status" : undefined}
              aria-live="polite"
              className={`text-xs font-semibold ${sent ? "text-green-600 dark:text-green-400" : "text-muted-foreground"}`}
            >
              {sent
                ? "Your message is sent — we'll reply within 24 hours. No spam—ever."
                : "We'll reply within 24 hours. No spam—ever."}
            </p>
            {captchaBox}
            <Button type="submit" variant="hero" disabled={submitting}>
              {submitting ? "Sending…" : "Send message"}
            </Button>
          </div>
        </form>

      </div>
    </section>
  );
};

export default Contact;
