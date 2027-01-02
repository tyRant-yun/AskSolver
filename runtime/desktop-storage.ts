import { managedLibraryBytes } from "./analysis/managed-studies.ts";
import { volumeSpace } from "./volume-space.ts";

export { workspaceCapacity } from "./volume-space.ts";

export function workspaceSpace(library: string, maxLibraryBytes?: number) {
  return volumeSpace(
    library,
    () => managedLibraryBytes(library),
    maxLibraryBytes,
  );
}
