import { createJobAgent } from "./agent.js";
import { BrowserRunner } from "../browser/runner.js";
import { runMigrations } from "../db/repository.js";
import { setServerUser } from "../db/repository.js";
import { getOrCreateUser, getUserPreferences, updateUserPreferences } from "../db/repository.js";

async function main() {
  console.log("Starting Job Hunter Agent...");

  // Init DB
  runMigrations();
  setServerUser();

  // Init browser
  const browser = new BrowserRunner();
  await browser.init(true);

  // Create agent
  const agent = createJobAgent(browser);

  // Subscribe to events for logging
  agent.subscribe((event) => {
    switch (event.type) {
      case "agent_start":
        console.log("[Agent] Started");
        break;
      case "agent_end":
        console.log("[Agent] Ended");
        break;
      case "tool_execution_start":
        console.log(`[Tool] ${event.toolName} started`);
        break;
      case "tool_execution_end":
        console.log(`[Tool] ${event.toolName} ended`);
        break;
    }
  });

  // Interactive CLI loop
  const readline = await import("readline");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const ask = (prompt: string): Promise<string> =>
    new Promise((res) => rl.question(prompt, res));

  console.log("\n=== Job Hunter Agent ===");
  console.log("Type your request or 'quit' to exit.\n");

  while (true) {
    const input = await ask("You: ");
    if (!input.trim() || input.toLowerCase() === "quit") break;

    try {
      await agent.prompt(input);
    } catch (err) {
      console.error("Error:", err);
    }
  }

  await browser.close();
  rl.close();
  console.log("Goodbye!");
}

main().catch(console.error);
