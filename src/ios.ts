/** Only the bundled WKWebView gets the message handler. The engine runs separately
 * in JavaScriptCore, where disk access is direct and there is no window. */
import type { TurnEvents } from "./lib/api";

type Message = Record<string, unknown>;
type Host = { postMessage(message: Message): Promise<any> };
export const ios: Host | undefined = typeof window !== "undefined" &&
  window.location?.protocol === "file:" ? (window as any).webkit?.messageHandlers?.weft : undefined;

declare global {
  var weftDisk: undefined | ((op: string, key: string, data: string) => string);
  var weftEvent: undefined | ((token: string, name: string, payload: unknown) => void);
}

export async function disk(op: string, key = "", data = ""): Promise<string> {
  if (globalThis.weftDisk) {
    const result = globalThis.weftDisk(op, key, data);
    if (result.startsWith("!")) throw new Error(result.slice(1));
    return result;
  }
  return ios!.postMessage({ op, key, data });
}

const listeners = new Map<string, TurnEvents>();
if (ios) globalThis.weftEvent = (token, name, payload) => {
  const events = listeners.get(token);
  if (name === "phase") events?.onPhase?.(String(payload));
  if (name === "delta") events?.onDelta?.(String(payload));
  if (name === "meta") events?.onMeta?.(payload as Record<string, unknown>);
  if (name === "read") events?.onRead?.(payload as Parameters<NonNullable<TurnEvents["onRead"]>>[0]);
};

export async function runNative(id: string, request: Message, events: TurnEvents, signal?: AbortSignal) {
  const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  listeners.set(token, events);
  const cancel = () => { void ios!.postMessage({ op: "cancel", token }).catch(() => {}); };
  try {
    if (signal?.aborted) return { kind: "cancel" };
    signal?.addEventListener("abort", cancel);
    return await ios!.postMessage({
      op: "run", token, id, ...request,
      key: localStorage.getItem("weft-openrouter-key"),
      endpoint: localStorage.getItem("weft-local-endpoint"),
    });
  } finally {
    signal?.removeEventListener("abort", cancel);
    listeners.delete(token);
  }
}
