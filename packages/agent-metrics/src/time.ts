export interface EpochMillisLike {
  readonly epochMilliseconds?: number | undefined;
  readonly epochMillis?: number | undefined;
}

export type TimestampInput = number | string | Date | EpochMillisLike | null | undefined;

export function toEpochMs(value: TimestampInput): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const epochMilliseconds = value.epochMilliseconds ?? value.epochMillis;
  if (typeof epochMilliseconds === "number" && Number.isFinite(epochMilliseconds)) {
    return epochMilliseconds;
  }
  return null;
}
