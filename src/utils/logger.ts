type LogLevel = "debug" | "info" | "warn" | "error";

const LogPrefix = {
  debug: "[DEBUG]",
  info: "[INFO] ",
  warn: "[WARN] ",
  error: "[ERROR]",
};

function format(args: unknown[]): string {
  return args
    .map((a) =>
      a instanceof Error
        ? `${a.message}\n${a.stack}`
        : typeof a === "object"
        ? JSON.stringify(a, null, 2)
        : String(a)
    )
    .join(" ");
}

function log(level: LogLevel, ...args: unknown[]): void {
  const ts = new Date().toISOString().slice(11, 23);
  const prefix = LogPrefix[level];
  console[level === "debug" ? "log" : level](`${ts} ${prefix} ${format(args)}`);
}

export const logger = {
  debug: (...a: unknown[]) => log("debug", ...a),
  info: (...a: unknown[]) => log("info", ...a),
  warn: (...a: unknown[]) => log("warn", ...a),
  error: (...a: unknown[]) => log("error", ...a),
};
