import { REGEXP_ONLY_DIGITS } from "input-otp";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";

/** Six boxes for a code from an email or an authenticator app. */
export default function CodeInput({ id, value, onChange, autoFocus = true }: { id: string; value: string; onChange: (code: string) => void; autoFocus?: boolean }) {
  return (
    <InputOTP
      id={id}
      maxLength={6}
      minLength={6}
      required
      autoFocus={autoFocus}
      pattern={REGEXP_ONLY_DIGITS}
      pasteTransformer={(text) => text.replace(/\D/g, "")}
      value={value}
      onChange={onChange}
    >
      <InputOTPGroup className="w-full gap-2">
        {[0, 1, 2, 3, 4, 5].map((i) => <InputOTPSlot key={i} index={i} className="h-12 w-full max-w-12 rounded-md border text-lg" />)}
      </InputOTPGroup>
    </InputOTP>
  );
}
