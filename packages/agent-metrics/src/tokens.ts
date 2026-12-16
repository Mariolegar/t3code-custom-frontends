export type ModelFamily = "anthropic" | "openai" | "google" | "other" | "unknown";

export interface EstimateTokensHint {
  model?: string | undefined;
  modelKey?: string | undefined;
  providerInstanceId?: string | undefined;
  family?: ModelFamily | undefined;
  calibrationFactor?: number | undefined;
}

export interface TokenEstimateDetail {
  tokens: number;
  rawTokens: number;
  characters: number;
  family: ModelFamily;
  familyFactor: number;
  calibrationFactor: number;
  estimated: true;
}

const FAMILY_FACTORS: Record<ModelFamily, number> = {
  anthropic: 1.0,
  openai: 1.0,
  google: 1.05,
  other: 1.03,
  unknown: 1.0,
};

const CJK_REGEX = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u;
const WORD_REGEX = /\p{L}[\p{L}\p{N}_]*|\p{N}+/u;
const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

function clampCalibration(value: number): number {
  return Math.min(4, Math.max(0.25, value));
}

export function normalizeCalibrationFactor(factor: number | undefined): number {
  if (factor === undefined || !Number.isFinite(factor) || factor <= 0) return 1;
  return clampCalibration(factor);
}

export function inferModelFamily(hint?: EstimateTokensHint | null): ModelFamily {
  if (hint?.family && hint.family !== "unknown") return hint.family;
  const haystack = [hint?.model, hint?.modelKey, hint?.providerInstanceId]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ")
    .toLowerCase();
  if (haystack.length === 0) return "unknown";
  if (/claude|anthropic/.test(haystack)) return "anthropic";
  if (/gpt|openai|chatgpt|codex|(^|[^a-z0-9])o[1-4]([^a-z0-9]|$)/.test(haystack)) return "openai";
  if (/gemini|google|gemma|vertex/.test(haystack)) return "google";
  return "other";
}

function segmentBaseTokens(text: string): number {
  let total = 0;
  let index = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined) break;
    const char = String.fromCodePoint(codePoint);
    const width = char.length;

    if (CJK_REGEX.test(char)) {
      total += 1;
      index += width;
      continue;
    }
    if (EMOJI_REGEX.test(char)) {
      total += 1;
      index += width;
      continue;
    }
    if (/\s/u.test(char)) {
      let whitespace = char;
      let cursor = index + width;
      while (cursor < text.length) {
        const next = text.codePointAt(cursor);
        if (next === undefined) break;
        const nextChar = String.fromCodePoint(next);
        if (!/\s/u.test(nextChar)) break;
        whitespace += nextChar;
        cursor += nextChar.length;
      }
      const newlines = (whitespace.match(/[\r\n]/g) ?? []).length;
      const otherWhitespace = whitespace.length - newlines;
      total += newlines * 0.5 + otherWhitespace * 0.05;
      index = cursor;
      continue;
    }

    const rest = text.slice(index);
    const wordMatch = WORD_REGEX.exec(rest);
    if (wordMatch && wordMatch.index === 0) {
      const word = wordMatch[0];
      total += Math.max(0.5, word.length / 4);
      index += word.length;
      continue;
    }
    const cjkMatch = CJK_REGEX.exec(rest);
    if (cjkMatch && cjkMatch.index === 0) {
      total += 1;
      index += cjkMatch[0].length;
      continue;
    }
    if (/[\p{P}\p{S}]/u.test(char)) {
      total += 0.8;
      index += width;
      continue;
    }
    total += 0.5;
    index += width;
  }
  return total;
}

export function estimateTokensDetailed(
  text: string,
  hint?: EstimateTokensHint | null,
): TokenEstimateDetail {
  const family = inferModelFamily(hint);
  const familyFactor = FAMILY_FACTORS[family];
  const calibrationFactor = normalizeCalibrationFactor(hint?.calibrationFactor);
  if (text.length === 0) {
    return {
      tokens: 0,
      rawTokens: 0,
      characters: 0,
      family,
      familyFactor,
      calibrationFactor,
      estimated: true,
    };
  }
  const rawTokens = segmentBaseTokens(text) * familyFactor * calibrationFactor;
  const tokens = rawTokens <= 0 ? 0 : Math.max(1, Math.round(rawTokens));
  return {
    tokens,
    rawTokens,
    characters: Array.from(text).length,
    family,
    familyFactor,
    calibrationFactor,
    estimated: true,
  };
}

export function estimateTokens(text: string, hint?: EstimateTokensHint | null): number {
  return estimateTokensDetailed(text, hint).tokens;
}

export function tokenEstimateFactor(hint?: EstimateTokensHint | null): number {
  return (
    FAMILY_FACTORS[inferModelFamily(hint)] * normalizeCalibrationFactor(hint?.calibrationFactor)
  );
}

export function estimateRawBaseTokens(text: string): number {
  return text.length === 0 ? 0 : segmentBaseTokens(text);
}

export function computeCalibrationFactor(
  estimatedTokens: number,
  actualTokens: number,
): number | null {
  if (
    !Number.isFinite(estimatedTokens) ||
    !Number.isFinite(actualTokens) ||
    estimatedTokens <= 0 ||
    actualTokens < 0
  ) {
    return null;
  }
  return clampCalibration(actualTokens / estimatedTokens);
}

export function blendCalibrationFactor(
  previousFactor: number | undefined,
  estimatedTokens: number,
  actualTokens: number,
  alpha = 0.2,
): number {
  const previous = normalizeCalibrationFactor(previousFactor);
  const observed = computeCalibrationFactor(estimatedTokens, actualTokens);
  if (observed === null) return previous;
  const weight = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 0.2;
  return clampCalibration(previous * (1 - weight) + observed * weight);
}
