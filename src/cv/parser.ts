import * as pdfjsLib from "pdfjs-dist";

// Set worker source to avoid CDN dependency
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export interface ParsedCv {
  rawText: string;
  skills: string[];
  experience: string[];
  suggestedTitles: string[];
}

export async function parsePdf(fileBuffer: ArrayBuffer): Promise<ParsedCv> {
  const pdf = await pdfjsLib.getDocument({ data: fileBuffer }).promise;
  const textParts: string[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    textParts.push(pageText);
  }

  const rawText = textParts.join("\n").trim();

  // Simple skill extraction based on common tech/non-tech skill keywords
  const skillKeywords = [
    // Tech
    "JavaScript", "TypeScript", "Python", "Java", "Go", "Rust", "C++", "C#",
    "React", "Vue", "Angular", "Node.js", "Django", "FastAPI", "Spring",
    "SQL", "PostgreSQL", "MongoDB", "Redis", "GraphQL", "REST",
    "AWS", "GCP", "Azure", "Docker", "Kubernetes", "Terraform",
    "Git", "CI/CD", "Linux", "Agile", "Scrum",
    // Non-tech
    "Project Management", "Leadership", "Communication", "Problem Solving",
    "Data Analysis", "Excel", "PowerPoint", "Presentation",
    "Sales", "Marketing", "Customer Success", "Account Management",
    "Product Management", "Strategy", "Analytics", "Reporting",
  ];

  const skills = skillKeywords.filter((s) =>
    rawText.toLowerCase().includes(s.toLowerCase())
  );

  // Extract experience sections (simplified - look for lines that look like job titles)
  const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
  const experience: string[] = [];
  let inExperienceSection = false;
  for (const line of lines) {
    if (/experience|work history|employment|professional background/i.test(line)) {
      inExperienceSection = true;
      continue;
    }
    if (inExperienceSection && experience.length < 5) {
      experience.push(line);
    }
  }

  return { rawText, skills, experience, suggestedTitles: [] };
}

export function extractSuggestedTitles(cvText: string, skills: string[]): string[] {
  // Heuristic: combine skills with common job title patterns
  // In production, this would call an LLM. For now, return empty and let agent infer.
  return [];
}
