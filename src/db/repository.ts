import { getDb, runMigrations as _runMigrations, type DbJob, type DbUser, type JobStatus } from "./schema.js";
export { runMigrations } from "./schema.js";
import { randomId } from "../utils/id.js";

export interface UserPreferences {
  location: string;
  remotePolicy: "remote" | "hybrid" | "onsite" | "any";
  salaryMin: number | null;
  salaryMax: number | null;
  seniority: "entry" | "mid" | "senior" | "lead" | "any";
}

const DEFAULT_PREFERENCES: UserPreferences = {
  location: "",
  remotePolicy: "any",
  salaryMin: null,
  salaryMax: null,
  seniority: "any",
};

// Server-side user singleton
let _serverUser: DbUser | null = null;

export function setServerUser(): DbUser {
  if (_serverUser) return _serverUser;
  const db = getDb();
  let user = db.prepare("SELECT * FROM user LIMIT 1").get() as DbUser | undefined;
  if (!user) {
    const now = Date.now();
    db.prepare(
      "INSERT INTO user (id, cv_text, preferences_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
    ).run(randomId(), "", JSON.stringify(DEFAULT_PREFERENCES), now, now);
    user = db.prepare("SELECT * FROM user LIMIT 1").get() as DbUser;
  }
  _serverUser = user;
  return user;
}

export function getOrCreateUser(): DbUser {
  return _serverUser ?? setServerUser();
}

export function updateUserCv(cvText: string, pdfPath: string | null): void {
  const db = getDb();
  const user = getOrCreateUser();
  db.prepare(
    "UPDATE user SET cv_text = ?, cv_pdf_path = ?, updated_at = ? WHERE id = ?"
  ).run(cvText, pdfPath, Date.now(), user.id);
}

export function updateUserPreferences(prefs: Partial<UserPreferences>): void {
  const db = getDb();
  const user = getOrCreateUser();
  const current = JSON.parse(user.preferences_json) as UserPreferences;
  const updated = { ...current, ...prefs };
  db.prepare(
    "UPDATE user SET preferences_json = ?, updated_at = ? WHERE id = ?"
  ).run(JSON.stringify(updated), Date.now(), user.id);
}

export function getUserPreferences(): UserPreferences {
  const user = getOrCreateUser();
  return JSON.parse(user.preferences_json) as UserPreferences;
}

// ── Jobs ─────────────────────────────────────────────────────────────────────

export function upsertJob(
  job: Omit<DbJob, "id" | "discovered_at" | "match_score" | "status" | "applied_at" | "notes">
): DbJob {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM jobs WHERE source_url = ?").get(job.source_url) as DbJob | undefined;
  if (existing) return existing;

  const now = Date.now();
  const id = randomId();
  db.prepare(`
    INSERT INTO jobs (id, source_url, source, title, company, location, salary_min, salary_max, description, discovered_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'discovered')
  `).run(id, job.source_url, job.source, job.title, job.company, job.location ?? null, job.salary_min ?? null, job.salary_max ?? null, job.description, now);
  return db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as DbJob;
}

export function updateJobStatus(jobId: string, status: JobStatus): void {
  const db = getDb();
  const appliedAt = status === "applied" ? Date.now() : null;
  db.prepare("UPDATE jobs SET status = ?, applied_at = ? WHERE id = ?").run(status, appliedAt, jobId);
}

export function updateJobMatchScore(jobId: string, score: number): void {
  const db = getDb();
  db.prepare("UPDATE jobs SET match_score = ? WHERE id = ?").run(score, jobId);
}

export function updateJobNotes(jobId: string, notes: string): void {
  const db = getDb();
  db.prepare("UPDATE jobs SET notes = ? WHERE id = ?").run(notes, jobId);
}

export function getJobsByStatus(status?: JobStatus): DbJob[] {
  const db = getDb();
  if (status) return db.prepare("SELECT * FROM jobs WHERE status = ? ORDER BY discovered_at DESC").all(status) as DbJob[];
  return db.prepare("SELECT * FROM jobs ORDER BY discovered_at DESC").all() as DbJob[];
}

export function getAllJobs(): DbJob[] {
  return getJobsByStatus();
}

// ── Alternative Titles ───────────────────────────────────────────────────────

export function setAlternativeTitles(userId: string, titles: Array<{ title: string; reason: string }>): void {
  const db = getDb();
  db.prepare("DELETE FROM alternative_titles WHERE user_id = ?").run(userId);
  const now = Date.now();
  for (const t of titles) {
    db.prepare(
      "INSERT INTO alternative_titles (id, user_id, title, reason, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(randomId(), userId, t.title, t.reason, now);
  }
}

export function getAlternativeTitles(userId: string): Array<{ title: string; reason: string }> {
  const db = getDb();
  return db.prepare("SELECT title, reason FROM alternative_titles WHERE user_id = ?").all(userId) as Array<{ title: string; reason: string }>;
}
