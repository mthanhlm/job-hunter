import Database from "better-sqlite3";
import { join } from "path";
import { randomId } from "../utils/id.js";

const DB_PATH = join(process.env.JOB_HUNTER_DATA_DIR ?? ".", "job-hunter.db");

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!_db) {
    _db = new Database(DB_PATH);
    _db.pragma("journal_mode = WAL");
    _db.pragma("foreign_keys = ON");
  }
  return _db;
}

export interface DbUser {
  id: string;
  cv_text: string;
  cv_pdf_path: string | null;
  preferences_json: string;
  created_at: number;
  updated_at: number;
}

export interface DbJob {
  id: string;
  source_url: string;
  source: string;
  title: string;
  company: string;
  location: string | null;
  salary_min: number | null;
  salary_max: number | null;
  description: string;
  discovered_at: number;
  match_score: number | null;
  status: JobStatus;
  applied_at: number | null;
  notes: string | null;
}

export type JobStatus =
  | "discovered"
  | "shortlisted"
  | "applied"
  | "interview"
  | "offer"
  | "rejected"
  | "skipped";

export interface DbAlternativeTitle {
  id: string;
  user_id: string;
  title: string;
  reason: string;
  created_at: number;
}

const SCHEMA_VERSION = 1;

export function runMigrations() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY);

    CREATE TABLE IF NOT EXISTS user (
      id TEXT PRIMARY KEY,
      cv_text TEXT NOT NULL DEFAULT '',
      cv_pdf_path TEXT,
      preferences_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      source_url TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      title TEXT NOT NULL,
      company TEXT NOT NULL,
      location TEXT,
      salary_min INTEGER,
      salary_max INTEGER,
      description TEXT NOT NULL DEFAULT '',
      discovered_at INTEGER NOT NULL,
      match_score REAL,
      status TEXT NOT NULL DEFAULT 'discovered',
      applied_at INTEGER,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS alternative_titles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES user(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_discovered_at ON jobs(discovered_at);
    CREATE INDEX IF NOT EXISTS idx_jobs_source ON jobs(source);
    CREATE INDEX IF NOT EXISTS idx_alternative_titles_user ON alternative_titles(user_id);
  `);

  const row = db.prepare("SELECT version FROM schema_version LIMIT 1").get() as { version: number } | undefined;
  const currentVersion = row?.version ?? 0;

  if (currentVersion < SCHEMA_VERSION) {
    db.prepare("INSERT OR REPLACE INTO schema_version (version) VALUES (?)").run(SCHEMA_VERSION);
  }
}
