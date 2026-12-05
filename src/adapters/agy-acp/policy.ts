/**
 * Use policy for the Antigravity ACP provider.
 *
 * The current Google FAQ permits the unmodified harness through supported interfaces,
 * including ACP and calling it as a tool or subagent from another harness. OpenCodex therefore
 * allows local Codex subagent turns when ACP is selected directly. It still refuses automatic
 * maintenance turns, combo machinery, subagent fallback routes and requests classified as remote.
 */
import { detectMemoryModelPhase } from "../../server/responses/memory-models";
import { currentRequestIsLocal } from "../../lib/request-peer-scope";

export const AGY_ACP_INTERACTIVE_ONLY = "agy_acp_interactive_only";
export const AGY_ACP_LOCAL_ONLY = "agy_acp_local_only";

export interface AgyAcpPolicySignals {
  headers: Headers;
  /** The request body, for the frame's own copy of Codex's turn metadata (WebSocket turns carry it there). */
  body?: unknown;
  inboundTransport?: "websocket";
  /** HTTP ingress already saw an unattended turn label before translating the request. */
  unattendedHttpTurn?: boolean;
  comboAttempt?: boolean;
  subagentFallback?: boolean;
  /** A combo's internal decision call (JEV): combo machinery, refused like a combo member. */
  internalDecisionCall?: boolean;
  /** Override for tests and callers that already hold the snapshot; defaults to the request scope. */
  local?: boolean;
}

export interface AgyAcpPolicyRefusal {
  status: 403;
  errorType: "permission_error";
  code: typeof AGY_ACP_INTERACTIVE_ONLY | typeof AGY_ACP_LOCAL_ONLY;
  message: string;
}

const INTERACTIVE_MESSAGE = "The Antigravity CLI (ACP) provider refuses Codex memory and automatic compaction turns, combo members and combo decision calls, and subagent-fallback routing. Use a Gemini API key or Vertex AI for shared or unattended maintenance workloads.";
const LOCAL_MESSAGE = "The Antigravity CLI (ACP) provider requires a local connection to the proxy host. Hub links and connections classified as remote are refused. Use a Gemini API key or Vertex AI for shared or programmatic workloads.";

/** Codex labels its own automatic compaction (`request_kind: "compaction"`, `trigger: "auto"`); a manual /compact is user-directed. */
function isAutoCompactionMetadata(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const metadata = JSON.parse(value) as { request_kind?: unknown; compaction?: { trigger?: unknown } | null } | null;
    return metadata?.request_kind === "compaction" && metadata.compaction?.trigger === "auto";
  } catch {
    return false;
  }
}

/**
 * A turn Codex itself labels as maintenance rather than delegated user work: the memory
 * pipeline or automatic compaction. Spawned threads are normal subagent turns and are allowed.
 */
function isUnattendedCodexTurn({ headers, body, inboundTransport }: AgyAcpPolicySignals): boolean {
  if (inboundTransport !== "websocket"
    && (headers.get("x-openai-subagent") === "memory_consolidation" || headers.has("x-openai-memgen-request"))) return true;
  const client = body && typeof body === "object" && "client_metadata" in body ? body.client_metadata : undefined;
  const turn = client && typeof client === "object" && "x-codex-turn-metadata" in client
    ? client["x-codex-turn-metadata"] : undefined;
  if (isAutoCompactionMetadata(turn)) return true;
  if (inboundTransport !== "websocket" && isAutoCompactionMetadata(headers.get("x-codex-turn-metadata"))) return true;
  if (inboundTransport !== "websocket" && detectMemoryModelPhase(undefined, headers) !== null) return true;
  return detectMemoryModelPhase(body, headers, { transport: "websocket" }) !== null;
}

/** Classify the original HTTP request before a bridge replaces its headers or body. */
export function isUnattendedAgyAcpHttpTurn(headers: Headers, body?: unknown): boolean {
  return isUnattendedCodexTurn({ headers, body });
}

/** The refusal for a turn this provider must not serve, or undefined when it may run. */
export function agyAcpPolicyRefusal(signals: AgyAcpPolicySignals): AgyAcpPolicyRefusal | undefined {
  if (signals.comboAttempt === true || signals.internalDecisionCall === true
    || signals.subagentFallback === true || signals.unattendedHttpTurn === true || isUnattendedCodexTurn(signals)) {
    return { status: 403, errorType: "permission_error", code: AGY_ACP_INTERACTIVE_ONLY, message: INTERACTIVE_MESSAGE };
  }
  const local = signals.local ?? currentRequestIsLocal();
  if (!local) return { status: 403, errorType: "permission_error", code: AGY_ACP_LOCAL_ONLY, message: LOCAL_MESSAGE };
  return undefined;
}
