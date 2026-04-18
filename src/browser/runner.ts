import {
  type Browser,
  type Page,
  chromium,
  type BrowserContext,
} from "playwright";
import { randomId } from "../utils/id.js";

export interface JobListing {
  sourceUrl: string;
  source: string;
  title: string;
  company: string;
  location: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  description: string;
}

export interface SearchConfig {
  source: string;
  searchUrl: string; // URL template with {{QUERY}} {{LOCATION}} placeholders
  parseJobCards: string; // CSS selector for job card containers
  extractJob: (card: import("playwright").Locator) => Promise<JobListing | null>;
  respectRobotsTxt?: boolean;
}

const SUPPORTED_SITES: Record<string, SearchConfig> = {
  linkedin: {
    source: "linkedin",
    searchUrl:
      "https://www.linkedin.com/jobs/search/?keywords={{QUERY}}&location={{LOCATION}}&f_TPR=r2592000",
    parseJobCards: ".job-card-container",
    async extractJob(card) {
      const url = await card.locator(".job-card-container__link").getAttribute("href");
      const title = await card.locator(".job-card-container__link").textContent();
      const company = await card.locator(".job-card-container__company-name").textContent();
      const location = await card.locator(".job-card-container__metadata-item").first().textContent();
      const salaryEl = card.locator(".salary-snippet-container");
      const salary = (await salaryEl.count()) > 0
        ? await salaryEl.textContent()
        : null;

      if (!url || !title) return null;
      return {
        sourceUrl: url.startsWith("http") ? url : `https://www.linkedin.com${url}`,
        source: "linkedin",
        title: title.trim(),
        company: company?.trim() ?? "",
        location: location?.trim() ?? null,
        salaryMin: parseSalary(salary)?.min ?? null,
        salaryMax: parseSalary(salary)?.max ?? null,
        description: "",
      };
    },
  },
  indeed: {
    source: "indeed",
    searchUrl: "https://www.indeed.com/jobs?q={{QUERY}}&l={{LOCATION}}&sort=date",
    parseJobCards: ".jobsearch-ResultsList > li",
    async extractJob(card) {
      const titleEl = card.locator(".jobTitle");
      const title = await titleEl.textContent();
      const companyEl = card.locator(".companyName");
      const company = await companyEl.textContent();
      const locationEl = card.locator(".companyLocation");
      const location = await locationEl.textContent();
      const salaryEl = card.locator(".salary-snippet-container");
      const salary = (await salaryEl.count()) > 0 ? await salaryEl.textContent() : null;
      const url = await card.locator("a.jcs-JobTitle").getAttribute("href");

      if (!title) return null;
      return {
        sourceUrl: url ? `https://www.indeed.com${url}` : "",
        source: "indeed",
        title: title.trim(),
        company: company?.trim() ?? "",
        location: location?.trim() ?? null,
        salaryMin: parseSalary(salary)?.min ?? null,
        salaryMax: parseSalary(salary)?.max ?? null,
        description: "",
      };
    },
  },
};

function parseSalary(salary: string | null): { min: number; max: number } | null {
  if (!salary) return null;
  // Handle "$120K - $150K" or "$120,000 - $150,000" formats
  const rangeMatch = salary.match(/\$?([\d,]+)K?\s*[-–]\s*\$?([\d,]+)K?/i);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1].replace(",", "")) * (rangeMatch[1].endsWith("K") ? 1000 : 1);
    const max = parseInt(rangeMatch[2].replace(",", "")) * (rangeMatch[2].endsWith("K") ? 1000 : 1);
    return { min, max };
  }
  // Single value: "$120K"
  const singleMatch = salary.match(/\$?([\d,]+)K/i);
  if (singleMatch) {
    const val = parseInt(singleMatch[1].replace(",", "")) * 1000;
    return { min: val, max: val };
  }
  return null;
}

export class BrowserRunner {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private headless = true;

  async init(headless = true): Promise<void> {
    this.headless = headless;
    this.browser = await chromium.launch({ headless });
    this.context = await this.browser.newContext({
      viewport: { width: 1280, height: 800 },
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
    this.page = await this.context.newPage();
  }

  async search(
    site: "linkedin" | "indeed",
    query: string,
    location: string,
    onProgress?: (msg: string) => void
  ): Promise<JobListing[]> {
    if (!this.page) throw new Error("Browser not initialized. Call init() first.");

    const config = SUPPORTED_SITES[site];
    if (!config) throw new Error(`Unsupported site: ${site}`);

    const searchUrl = config.searchUrl
      .replace("{{QUERY}}", encodeURIComponent(query))
      .replace("{{LOCATION}}", encodeURIComponent(location));

    onProgress?.(`Navigating to ${site}...`);
    await this.page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });

    // Scroll to load more results
    onProgress?.("Loading results...");
    for (let i = 0; i < 3; i++) {
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await this.page.waitForTimeout(1500);
    }

    const jobs: JobListing[] = [];
    const cards = await this.page.locator(config.parseJobCards).all();

    onProgress?.(`Found ${cards.length} job cards, extracting...`);

    for (const card of cards) {
      try {
        const job = await config.extractJob(card);
        if (job && job.sourceUrl) {
          jobs.push(job);
        }
      } catch {
        // Skip failed extractions silently
      }
    }

    onProgress?.(`Extracted ${jobs.length} jobs.`);
    return jobs;
  }

  async navigateToJob(sourceUrl: string, onProgress?: (msg: string) => void): Promise<string> {
    if (!this.page) throw new Error("Browser not initialized.");

    onProgress?.(`Opening: ${sourceUrl}`);
    await this.page.goto(sourceUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });

    // Get full job description
    const description = await this.page.evaluate(() => {
      const el = document.querySelector(".description__text, .jobsearch-JobComponent-embeddedBody, [data-embedded-job-detail]");
      return el?.textContent?.trim() ?? "";
    });

    return description;
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}

export { SUPPORTED_SITES };
