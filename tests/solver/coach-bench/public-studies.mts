import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compactTrial } from "../../../runtime/engines/compact-trial.ts";
import { compactPin } from "../../../runtime/go-solver-assets.ts";
import { verifyPolicyImport } from "../../../runtime/engines/policy-archive-reader.ts";
import { StudyReader } from "../../../runtime/engines/offline-study-reader.ts";
import { OfflineStudies } from "../../../runtime/analysis/offline-study.ts";
import { researchService } from "../../../runtime/research/service.ts";
import { studyRange } from "../../../contracts/solver/offline-study.ts";

// Public Core 942c48e W1 fixtures. The two encodings share one frozen
// strategy per street. No native training or network access in this gate.
export const studies = {
  river: {
    id: "eb175041ca5f24c5f26ae837371330f05eda6a0c5897e01143ad25d642528dd0",
    sha: "4f77589ee527d12376ca697acfbe83ed25461385511999634e39672944a45271",
    full: "30d834d9f7c0f20d4ffaaa733a4e06ab000fd084e674d7e4b18c18452550494a",
    fullSha: "10c7b0b57f8b0d5dcc694f0baf138b57ad3bfd6660c9c6556c375440cc1d4ea1",
  },
  turn: {
    id: "00abf6e4afc48d340ef3690a190593a788103a61c7109e46c5f1e0b56a0a70f9",
    sha: "dbe7faec618bc85018b17836d81795b42161e6834ceb62f6df4ac25d468d5ec5",
    full: "3e36c30411e529600ffad9eedb97ddd2baaf32a86715299fc348fc30a5f5ef4c",
    fullSha: "9b19348047c76a4ae46ee3109e5e721b24ab1a0f60795842cb37e03e1533d9cb",
  },
  flop: {
    id: "7c93a75511659213319a1d350591992f95533cde5969de99ab854b1478a38cb8",
    sha: "fd87e1edc0ba8a72fb070abefe6af7c491f2e3ee006e22c926a9ba41b8ad1b7c",
    full: "cd092e1956618bf32e8413a25996699826385eb3ae0c25c4442cc639259ad691",
    fullSha: "d50ffa58900de5d1e346e0ce9e0c61be2b4ff14690c1a44e076c0aa316ae4967",
  },
};
export type Street = keyof typeof studies;

export function sourceFiles(street: Street) {
  const root = process.env.COACH_STUDIES;
  assert(root, "Set COACH_STUDIES to the public W1 parent directory");
  const pin = studies[street];
  const verified = (file: string, sha: string) => {
    const path = join(root, street, file);
    assert.equal(
      createHash("sha256").update(readFileSync(path)).digest("hex"),
      sha,
      street + "/" + file,
    );
    return path;
  };
  return {
    policy: verified("policy.rls", pin.sha),
    full: verified("full.rls", pin.fullSha),
  };
}

export async function openBench(streets: Street[], library = new OfflineStudies(() => true)) {
  const root = process.env.COACH_RUNTIME;
  assert(root, "Set COACH_RUNTIME to a verified DesktopV1 payload");
  const directory = mkdtempSync(join(tmpdir(), "coach-public-"));
  const accepted = new Map<Street, StudyReader>();
  const cpu = compactTrial(
    { root, ...compactPin },
    directory,
    undefined,
    undefined,
    true,
  );
  const service = researchService(
    library,
    () => true,
    cpu,
    undefined,
    join(directory, "research-knowledge.sqlite"),
  );
  const close = async () => {
    await service.close();
    await library.close();
    await Promise.all([...accepted.values()].map((reader) => reader.close()));
    await cpu.close();
    rmSync(directory, { recursive: true, force: true });
  };
  try {
    assert(cpu.host.policyHost);
    for (const street of streets) {
      const { id, full } = studies[street],
        files = sourceFiles(street);
      const archive = join(cpu.catalog.library, randomUUID() + ".rls");
      copyFileSync(files.policy, archive);
      const label = "W1 " + street;
      const receipt = await verifyPolicyImport(cpu.host.policyHost, {
        archive,
        manifestSha256: id,
        label,
      });
      cpu.catalog.publish(archive, receipt, label, id);
      const reader = new StudyReader(cpu.host, {
        archive: files.full,
        manifestSha256: full,
        label: label + " Full",
      });
      accepted.set(street, reader);
      await reader.start();
    }
    return {
      service,
      close,
      // Use the same mounted book as the desktop menu, never its returned
      // values as the independent oracle.
      desktop: library.view.bind(library),
      indices: library.researchIndices.bind(library),
      reference(street: Street, path: (number | string)[], seat: 0 | 1) {
        const reader = accepted.get(street);
        assert(reader);
        return reader.request(studyRange, { op: "range", path, seat });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
