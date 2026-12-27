import { cn } from "@/lib/utils";
import { riderStatus, type RiderState } from "@/lib/riderStatus";

const COLORS = {
  red: ["bg-red-500/15 text-red-700 dark:text-red-300", "bg-red-500"],
  yellow: ["bg-yellow-400/25 text-yellow-900 dark:text-yellow-200", "bg-yellow-400"],
  orange: ["bg-orange-500/20 text-orange-800 dark:text-orange-300", "bg-orange-500"],
  green: ["bg-green-600/15 text-green-800 dark:text-green-300", "bg-green-600"],
};

export default function RiderStatusPill({ rider }: { rider: RiderState }) {
  const { color, label } = riderStatus(rider);
  const [pill, dot] = COLORS[color];
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold", pill)}>
      <span aria-hidden className={cn("h-2 w-2 rounded-full", dot)} />
      {label}
    </span>
  );
}
