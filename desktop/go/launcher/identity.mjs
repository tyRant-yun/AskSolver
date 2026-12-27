// The host and offline packer agree on admissible DesktopV1 versions.
// A clean source checkout supplies the product version. Only a ticket
// supplies a sequence number; the product builder never invents one.
import assert from "node:assert/strict";

export function productVersion(value) {
  assert.match(
    value,
    /^(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})(?:-preview\.[1-9][0-9]{0,7})?$/,
  );
  const [major, minor, patch] = value.split("-")[0].split(".").map(Number);
  assert(
    value === "0.4.0" || major > 0 || minor > 4 || (minor === 4 && patch > 0),
    "Version predates DesktopV1",
  );
  return value;
}

export function identity(serial, tag, commit) {
  assert.match(serial, /^[1-9][0-9]{0,8}$/);
  assert.match(tag, /^v/);
  productVersion(tag.slice(1));
  assert.match(commit, /^[0-9a-f]{40}$/);
  assert.equal(
    serial === "1",
    tag === "v0.4.0",
    "Unexpected DesktopV1 sequence",
  );
}
