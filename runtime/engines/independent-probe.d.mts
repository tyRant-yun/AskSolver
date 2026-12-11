export function probeIndependentEngine(
  installRoot: string,
  pin: { sourceCommit: string; manifestSha256: string },
  signal?: AbortSignal,
): Promise<{ path: string; sourceCommit: string; sha256: string; protocol: string; capabilities: string[] }>;
