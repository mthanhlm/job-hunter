import { NextRequest, NextResponse } from "next/server";
import { createJobAgent } from "@/agent/agent";
import { BrowserRunner } from "@/browser/runner";
import { runMigrations } from "@/db/repository";
import { setServerUser } from "@/db/repository";
import { logger } from "@/utils/logger";

// Initialize on module load
runMigrations();
setServerUser();

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const { prompt } = body as { prompt?: string };

  if (!prompt?.trim()) {
    return NextResponse.json({ error: "Missing prompt" }, { status: 400 });
  }

  logger.info("[agent] Starting agent session:", prompt.slice(0, 80));

  let browser: BrowserRunner | null = null;
  let agent: ReturnType<typeof createJobAgent> | null = null;

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      try {
        browser = new BrowserRunner();
        await browser.init(true);

        agent = createJobAgent(browser);

        agent.subscribe((event) => {
          // Forward all agent events to the client
          send({ type: event.type, payload: event });
          logger.debug(`[agent.event] ${event.type}`);
        });

        await agent.prompt(prompt);
        send({ type: "done" });
        logger.info("[agent] Session ended normally");
      } catch (err) {
        logger.error("[agent] Session error:", err);
        send({ type: "error", error: String(err) });
      } finally {
        await browser?.close();
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
