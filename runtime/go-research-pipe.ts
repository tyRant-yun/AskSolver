import { constants } from "node:crypto";
import { z } from "zod";

const id = z.string().regex(/^[0-9a-f]{64}$/);

export const pipeGrant = z.strictObject({
  pipe: id,
  token: id,
  scope: z.enum(["read", "compute"]),
});

export function researchPipe(name: string) {
  return "\\\\.\\pipe\\asksolver-research-" + id.parse(name);
}

// A stale discovery file must not send a bearer token or even a question to
// another process listening under the old name. Require a fresh, mutually
// authenticated PSK handshake on each call. No certificates or session tickets.
export const pipeTLS = {
  minVersion: "TLSv1.2",
  maxVersion: "TLSv1.2",
  ciphers: "PSK-AES256-GCM-SHA384",
  secureOptions: constants.SSL_OP_NO_TICKET,
} as const;
