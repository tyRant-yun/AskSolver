const channel = "asksolver/tyRant-yun/AskSolver/win-x64/desktop/1";
const tag =
  /^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})(?:-preview\.([1-9]\d{0,7}))?$/;
const channelFor = (value: string) =>
  value.includes("-preview.") ? channel + "/preview/1" : channel;
function parts(value: string) {
  const match = tag.exec(value);
  if (!match) throw Error("version");
  return [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
    Number(match[4] ?? Infinity),
  ];
}
const sequence = /^[1-9]\d{0,8}$/;
const hash = /^[0-9a-f]{64}$/;

export type DesktopIdentity = {
  channel: string;
  tag: string;
  serial: string;
  pin: string;
};
let current: Promise<DesktopIdentity | undefined> | undefined;

// The signed application inventory includes this public resource. There is no
// network update authority or access to local executables in the renderer.
export function desktopIdentity(): Promise<DesktopIdentity | undefined> {
  if (!document.querySelector('script[src="/host.js"]'))
    return Promise.resolve(undefined);
  return (current ??= fetch("/assets/desktop-v1.json", {
    redirect: "error",
    cache: "no-store",
  })
    .then(async (response) => {
      if (!response.ok) return;
      const info: DesktopIdentity = await response.json();
      if (
        typeof info.tag === "string" &&
        tag.test(info.tag) &&
        info.channel === channelFor(info.tag) &&
        sequence.test(info.serial) &&
        typeof info.pin === "string" &&
        info.pin.length <= 2048
      )
        return info;
    })
    .catch(() => undefined));
}

function decode(value: string) {
  const raw = atob(value);
  if (btoa(raw) !== value) throw Error("base64");
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function verifyInstallerTicket(info: DesktopIdentity, file: Blob) {
  if (!file.size || file.size > 8192) throw Error("ticket size");
  const text = new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: true,
  }).decode(await file.arrayBuffer());
  if (/[^\x20-\x7e\n]/.test(text)) throw Error("ticket encoding");
  const lines = text.split("\n");
  const [
    protocol,
    serial,
    version,
    commit,
    ticket,
    name,
    length,
    digest,
    signature,
  ] = lines;
  if (
    lines.length !== 9 ||
    protocol !== channelFor(version) + "/installers/1" ||
    !sequence.test(serial) ||
    !tag.test(version) ||
    !/^[0-9a-f]{40}$/.test(commit) ||
    !hash.test(ticket) ||
    !hash.test(digest) ||
    name !== "AskSolver-" + version.slice(1) + "-win-x64.exe" ||
    !/^[1-9]\d{0,9}$/.test(length) ||
    Number(length) > 1832 * 1048576 + 8204
  )
    throw Error("identity");
  const algorithm = "RSASSA-PKCS1-v1_5";
  const key = await crypto.subtle.importKey(
    "spki",
    decode(info.pin),
    { name: algorithm, hash: "SHA-256" },
    false,
    ["verify"],
  );
  const body = new TextEncoder().encode(lines.slice(0, 8).join("\n"));
  if (!(await crypto.subtle.verify(algorithm, key, decode(signature), body)))
    throw Error("signature");
  const a = parts(version),
    b = parts(info.tag);
  const first = a.findIndex((value, i) => value !== b[i]);
  const newer =
    Number(serial) > Number(info.serial) && first >= 0 && a[first] > b[first];
  return {
    name,
    bytes: Number(length),
    hash: digest,
    newer,
    preview: channelFor(version) !== channel,
  };
}
