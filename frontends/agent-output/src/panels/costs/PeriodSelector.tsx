import { PERIOD_OPTIONS, type PeriodId } from "./model";
import "./costs.css";

export function PeriodSelector({
  value,
  onChange,
  label,
}: {
  readonly value: PeriodId;
  readonly onChange: (period: PeriodId) => void;
  readonly label: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {PERIOD_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          className="segment"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
