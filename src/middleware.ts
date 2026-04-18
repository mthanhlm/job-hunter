import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/utils/logger";

export function middleware(request: NextRequest) {
  const { method, url } = request;
  const start = Date.now();

  logger.info(`[${method}] ${new URL(url).pathname}`);

  const response = NextResponse.next();

  const duration = Date.now() - start;
  logger.info(`[${method}] ${new URL(url).pathname} → ${response.status} (${duration}ms)`);

  return response;
}

export const config = {
  matcher: ["/api/:path*"],
};
