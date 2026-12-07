/** 脱敏：证据包 / 日志中抹掉 Key 与敏感头 */

const KEY_PATTERNS: RegExp[] = [
  /sk-[a-zA-Z0-9]{10,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /("?(?:api[_-]?key|authorization|token|secret)"?\s*[:=]\s*")([^"]+)(")/gi,
  /(api[_-]?key=)([^&\s"']+)/gi,
  /(access_token=)([^&\s"']+)/gi,
];

export function redactText(input: string): string {
  let out = input;
  for (const re of KEY_PATTERNS) {
    out = out.replace(re, (match, ...args) => {
      // groups form: for Bearer / sk- replace whole; for capture groups keep prefix/suffix
      if (args.length >= 3 && typeof args[0] === "string" && typeof args[2] === "string") {
        return `${args[0]}***${args[2]}`;
      }
      if (args.length >= 2 && typeof args[0] === "string") {
        return `${args[0]}***`;
      }
      return match.replace(/sk-[a-zA-Z0-9]{10,}/g, "sk-***").replace(/Bearer\s+\S+/gi, "Bearer ***");
    });
  }
  return out;
}

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const keyLower = k.toLowerCase();
      if (["authorization", "apikey", "api_key", "api-key", "token", "secret", "password"].includes(keyLower)) {
        out[k] = "***";
      } else {
        out[k] = redactValue(v);
      }
    }
    return out;
  }
  return value;
}
