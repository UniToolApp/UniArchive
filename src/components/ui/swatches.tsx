import { Check } from "lucide-react";
import { cn } from "../../lib/cn";
import { SWATCHES } from "../../lib/types";

export function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div role="radiogroup" className="flex flex-wrap gap-2">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={c === value}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn("u-press grid size-7 place-items-center rounded-full outline-none ring-offset-2 ring-offset-surface focus-visible:ring-2 focus-visible:ring-ring", c === value && "ring-2 ring-[var(--c)]")}
          style={{ background: c, ["--c" as string]: c }}
        >
          {c === value && <Check className="u-pop size-3.5 text-white" strokeWidth={3} />}
        </button>
      ))}
    </div>
  );
}
