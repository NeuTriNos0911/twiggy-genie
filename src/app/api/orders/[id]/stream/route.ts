import type { NextRequest } from "next/server";
import { requireAuthenticatedRequest, toApiErrorResponse } from "@/lib/http-auth";
import { enforceNoSpoofedUserId } from "@/lib/query-params";
import { getOrder } from "@/services/orders";

const SSE_MAX_WINDOW_MS = 24_000;
const SSE_POLL_INTERVAL_MS = 2_000;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const auth = await requireAuthenticatedRequest(request);
    enforceNoSpoofedUserId(request, auth.userId);
    const { id } = await context.params;

    const initialOrder = await getOrder(auth, id);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        let lastStatus = initialOrder.status;
        const startedAt = Date.now();
        let intervalId: ReturnType<typeof setInterval> | null = null;

        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (intervalId !== null) {
            clearInterval(intervalId);
            intervalId = null;
          }
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        };

        const sendEvent = (event: string, data: unknown) => {
          if (closed) return;
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        sendEvent("order", { order: initialOrder });

        if (initialOrder.status === "DELIVERED" || initialOrder.status === "CANCELLED") {
          cleanup();
          return;
        }

        request.signal.addEventListener("abort", cleanup, { once: true });

        intervalId = setInterval(async () => {
          if (closed) return;
          try {
            if (Date.now() - startedAt >= SSE_MAX_WINDOW_MS) {
              sendEvent("reconnect", { reason: "window_elapsed", retryMs: 1500 });
              cleanup();
              return;
            }
            const latest = await getOrder(auth, id);
            if (latest.status !== lastStatus) {
              lastStatus = latest.status;
              sendEvent("order", { order: latest });
            } else {
              sendEvent("heartbeat", {
                status: latest.status,
                remainingMinutes: latest.remainingMinutes,
              });
            }
            if (latest.status === "DELIVERED" || latest.status === "CANCELLED") {
              cleanup();
            }
          } catch {
            sendEvent("reconnect", { reason: "transient_error", retryMs: 2500 });
            cleanup();
          }
        }, SSE_POLL_INTERVAL_MS);
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error: unknown) {
    return toApiErrorResponse(error);
  }
}
