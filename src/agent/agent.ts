import { Agent } from "@mariozechner/pi-agent-core";
import { getModel, streamSimple } from "@mariozechner/pi-ai";
import {
  type AgentTool,
  type AgentToolResult,
} from "@mariozechner/pi-agent-core";
import { Type } from "@sinclair/typebox";
import { BrowserRunner, type JobListing } from "../browser/runner.js";
import {
  getOrCreateUser,
  updateUserCv,
  updateUserPreferences,
  upsertJob,
  updateJobStatus,
  updateJobMatchScore,
  getJobsByStatus,
  getAllJobs,
  getUserPreferences,
  type UserPreferences,
} from "../db/repository.js";
import { parsePdf, extractSuggestedTitles } from "../cv/parser.js";
import { randomId } from "../utils/id.js";

// ── Tool Definitions ─────────────────────────────────────────────────────────

function makeTools(browserRunner: BrowserRunner) {
  const tools: AgentTool<any>[] = [
    {
      name: "search_jobs",
      label: "Search Jobs",
      description:
        "Search for jobs on LinkedIn or Indeed using a browser. Returns discovered job listings.",
      parameters: Type.Object({
        site: Type.Union([Type.Literal("linkedin"), Type.Literal("indeed")]),
        query: Type.String(),
        location: Type.String(),
      }),
      execute: async (toolCallId, params) => {
        const jobs = await browserRunner.search(
          params.site,
          params.query,
          params.location
        );
        return {
          content: [
            {
              type: "text",
              text: `Found ${jobs.length} jobs on ${params.site}. Jobs: ${jobs
                .map((j) => `${j.title} at ${j.company} (${j.sourceUrl})`)
                .join("; ")}`,
            },
          ],
          details: { count: jobs.length, jobs },
        };
      },
    },
    {
      name: "save_job",
      label: "Save Job",
      description: "Save a discovered job to the local database.",
      parameters: Type.Object({
        sourceUrl: Type.String(),
        source: Type.String(),
        title: Type.String(),
        company: Type.String(),
        location: Type.String(),
        salaryMin: Type.Optional(Type.Number()),
        salaryMax: Type.Optional(Type.Number()),
        description: Type.String(),
      }),
      execute: async (toolCallId, params) => {
        upsertJob({
          source_url: params.sourceUrl,
          source: params.source,
          title: params.title,
          company: params.company,
          location: params.location,
          salary_min: params.salaryMin ?? null,
          salary_max: params.salaryMax ?? null,
          description: params.description,
        });
        return {
          content: [{ type: "text", text: `Saved: ${params.title} at ${params.company}` }],
          details: { saved: true },
        };
      },
    },
    {
      name: "get_jobs",
      label: "Get All Jobs",
      description: "Retrieve all jobs from the local database, optionally filtered by status.",
      parameters: Type.Object({
        status: Type.Optional(
          Type.Union([
            Type.Literal("discovered"),
            Type.Literal("shortlisted"),
            Type.Literal("applied"),
            Type.Literal("interview"),
            Type.Literal("offer"),
            Type.Literal("rejected"),
            Type.Literal("skipped"),
          ])
        ),
      }),
      execute: async (toolCallId, params) => {
        const jobs = getJobsByStatus(params.status);
        return {
          content: [
            {
              type: "text",
              text: `${jobs.length} jobs (${params.status ?? "all"}): ${jobs
                .map((j) => `[${j.status}] ${j.title} @ ${j.company}`)
                .join("; ")}`,
            },
          ],
          details: { jobs },
        };
      },
    },
    {
      name: "update_job_status",
      label: "Update Job Status",
      description: "Update the application status of a saved job.",
      parameters: Type.Object({
        jobId: Type.String(),
        status: Type.Union([
          Type.Literal("discovered"),
          Type.Literal("shortlisted"),
          Type.Literal("applied"),
          Type.Literal("interview"),
          Type.Literal("offer"),
          Type.Literal("rejected"),
          Type.Literal("skipped"),
        ]),
      }),
      execute: async (toolCallId, params) => {
        updateJobStatus(params.jobId, params.status);
        return {
          content: [{ type: "text", text: `Updated job ${params.jobId} to ${params.status}` }],
          details: { updated: true },
        };
      },
    },
    {
      name: "upload_cv",
      label: "Upload CV",
      description:
        "Parse and store a CV from a PDF file. Extracts skills and experience for job matching.",
      parameters: Type.Object({
        pdfData: Type.String(), // base64 encoded PDF
        filename: Type.String(),
      }),
      execute: async (toolCallId, params) => {
        const binary = Uint8Array.from(atob(params.pdfData), (c) => c.charCodeAt(0));
        const parsed = await parsePdf(binary.buffer);
        const suggested = extractSuggestedTitles(parsed.rawText, parsed.skills);
        updateUserCv(parsed.rawText, params.filename);
        return {
          content: [
            {
              type: "text",
              text: `CV parsed. Skills found: ${parsed.skills.join(", ") || "none"}. Experience entries: ${parsed.experience.length}.`,
            },
          ],
          details: {
            skills: parsed.skills,
            experience: parsed.experience,
            suggestedTitles: suggested,
            rawTextLength: parsed.rawText.length,
          },
        };
      },
    },
    {
      name: "get_preferences",
      label: "Get Preferences",
      description: "Get the current user's job search preferences.",
      parameters: Type.Object({}),
      execute: async () => {
        const prefs = getUserPreferences();
        return {
          content: [
            {
              type: "text",
              text: `Preferences: location=${prefs.location}, remote=${prefs.remotePolicy}, salary=${prefs.salaryMin ?? "unset"}-${prefs.salaryMax ?? "unset"}, seniority=${prefs.seniority}`,
            },
          ],
          details: prefs,
        };
      },
    },
    {
      name: "update_preferences",
      label: "Update Preferences",
      description: "Update the user's job search preferences.",
      parameters: Type.Object({
        location: Type.Optional(Type.String()),
        remotePolicy: Type.Optional(Type.Union([Type.Literal("remote"), Type.Literal("hybrid"), Type.Literal("onsite"), Type.Literal("any")])),
        salaryMin: Type.Optional(Type.Number()),
        salaryMax: Type.Optional(Type.Number()),
        seniority: Type.Optional(Type.Union([Type.Literal("entry"), Type.Literal("mid"), Type.Literal("senior"), Type.Literal("lead"), Type.Literal("any")])),
      }),
      execute: async (toolCallId, params) => {
        updateUserPreferences(params);
        return {
          content: [{ type: "text", text: "Preferences updated." }],
          details: { updated: true },
        };
      },
    },
  ];

  return tools;
}

const SYSTEM_PROMPT = `You are Job Hunter, an AI-powered job discovery assistant.

Your role is to help the user find jobs that match their CV and preferences.
You discover jobs by browsing job sites (LinkedIn, Indeed) using Playwright.
You save jobs to a local database and help the user track their application status.

Key principles:
- ALWAYS use the browse_and_discover workflow when asked to find jobs
- Be proactive: suggest alternative job titles the user may not have considered
- Help deduplicate: don't save the same job twice
- Provide match reasoning when presenting jobs
- NEVER apply to jobs automatically — the user applies manually

Workflows:

## browse_and_discover
1. Get user CV and preferences (check database)
2. Construct search queries from CV skills + suggested titles + preferences
3. Search on selected job sites via the browser
4. Save discovered jobs to database
5. Report summary with match scores

## suggest_alternatives
1. Review user's skills and experience
2. Suggest 5-10 adjacent job titles they may not have considered
3. Explain WHY each title is a good fit

## track_applications
1. Show all saved jobs grouped by status
2. Highlight any that need attention (interview scheduled, etc.)
`;

export function createJobAgent(browserRunner: BrowserRunner, modelId?: string): Agent {
  const tools = makeTools(browserRunner);

  return new Agent({
    initialState: {
      systemPrompt: SYSTEM_PROMPT,
      model: getModel("anthropic", (modelId ?? "claude-sonnet-4-5") as any),
      thinkingLevel: "medium",
      messages: [],
      tools,
    },
    convertToLlm: defaultConvertToLlm,
    streamFn: streamSimple,
    getApiKey: (provider) => process.env[apiKeyEnv(provider)] ?? undefined,
  });
}

function defaultConvertToLlm(messages: any[]): any[] {
  return messages
    .map((m) => {
      if (m.role === "user-with-attachments") {
        return { role: "user", content: m.content };
      }
      if (m.role === "artifact") return null;
      return m;
    })
    .filter(Boolean);
}

function apiKeyEnv(provider: string): string {
  const map: Record<string, string> = {
    anthropic: "ANTHROPIC_API_KEY",
    openai: "OPENAI_API_KEY",
    google: "GEMINI_API_KEY",
  };
  return map[provider] ?? `${provider.toUpperCase()}_API_KEY`;
}
