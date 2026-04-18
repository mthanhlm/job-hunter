import { NextRequest, NextResponse } from "next/server";
import { runMigrations, getAllJobs, getJobsByStatus, updateJobStatus, getOrCreateUser, getUserPreferences, updateUserPreferences, updateUserCv, setServerUser, type UserPreferences } from "@/db/repository";
import { logger } from "@/utils/logger";

runMigrations();
setServerUser();

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  logger.info(`[GET] /api/jobs`);
  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") ?? undefined;

  const jobs = status ? getJobsByStatus(status as any) : getAllJobs();
  return NextResponse.json({ jobs });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const { action } = body;
  logger.info(`[POST] /api/jobs action=${action}`);

  switch (action) {
    case "update_status": {
      const { jobId, status } = body;
      updateJobStatus(jobId, status);
      return NextResponse.json({ ok: true });
    }
    case "get_preferences": {
      const prefs = getUserPreferences();
      return NextResponse.json({ prefs });
    }
    case "update_preferences": {
      const prefs = body.preferences as Partial<UserPreferences>;
      updateUserPreferences(prefs);
      return NextResponse.json({ ok: true });
    }
    case "get_user": {
      const user = getOrCreateUser();
      return NextResponse.json({ user });
    }
    case "update_cv": {
      const { cvText, pdfPath } = body;
      updateUserCv(cvText, pdfPath ?? null);
      return NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
}
