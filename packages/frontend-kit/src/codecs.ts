import {
  OrchestrationV2ShellStreamItem,
  OrchestrationV2ThreadStreamItem,
  UsageSummary,
} from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const threadStreamItemDecoder = Schema.decodeUnknownOption(
  Schema.toCodecJson(OrchestrationV2ThreadStreamItem),
);
const shellStreamItemDecoder = Schema.decodeUnknownOption(
  Schema.toCodecJson(OrchestrationV2ShellStreamItem),
);
const usageSummaryDecoder = Schema.decodeUnknownOption(Schema.toCodecJson(UsageSummary));

export function decodeThreadStreamItem(value: unknown): OrchestrationV2ThreadStreamItem | null {
  return Option.getOrNull(threadStreamItemDecoder(value));
}

export function decodeShellStreamItem(value: unknown): OrchestrationV2ShellStreamItem | null {
  return Option.getOrNull(shellStreamItemDecoder(value));
}

export function decodeUsageSummary(value: unknown): UsageSummary | null {
  return Option.getOrNull(usageSummaryDecoder(value));
}
