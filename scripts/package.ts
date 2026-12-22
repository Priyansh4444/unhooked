// bun scripts/package.ts [chrome|firefox|safari|all]   (default: all)
// Production builds plus reproducible ZIPs: sorted entries and fixed timestamps.
import { crc32 } from "node:zlib";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { buildExtension } from "../build.ts";
import type { Target } from "../build/manifest.ts";
import pkg from "../package.json" with { type: "json" };

async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/** Midnight on 1 January 2000, the way ZIP writes it: every package has the same date. */
const DATE = ((2000 - 1980) << 9) | (1 << 5) | 1;

/**
 * A plain ZIP, written here for its compressor: libdeflate at its highest level finds about 5%
 * more than a level 9 zlib, in the ordinary format every browser and store reads.
 */
export function zip(entries: [name: string, data: Uint8Array][]): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  for (const [name, data] of entries) {
    const path = Buffer.from(name);
    const packed = Bun.deflateSync(data as Uint8Array<ArrayBuffer>, {
      level: 12,
      library: "libdeflate",
    });
    const deflated = packed.length < data.length;
    const body = deflated ? packed : data;
    // What the entry's own header and the directory's copy of it both say.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); // needs ZIP 2.0
    shared.writeUInt16LE(0x800, 2); // names are UTF-8
    shared.writeUInt16LE(deflated ? 8 : 0, 4);
    shared.writeUInt16LE(DATE, 8);
    shared.writeUInt32LE(crc32(data), 10);
    shared.writeUInt32LE(body.length, 14);
    shared.writeUInt32LE(data.length, 18);
    shared.writeUInt16LE(path.length, 22);
    const offset = Buffer.alloc(14);
    offset.writeUInt32LE(at, 10);
    const local = [Buffer.from("PK\x03\x04"), shared, path, body];
    parts.push(...local);
    directory.push(Buffer.from("PK\x01\x02\x14\x00"), shared, offset, path);
    at += local.reduce((sum, part) => sum + part.length, 0);
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(
    directory.reduce((sum, part) => sum + part.length, 0),
    12,
  );
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

/** Builds one browser into `outdir` and returns the path of its ZIP in `zipDir`. */
export async function packageTarget(
  target: Target,
  outdir: string,
  zipDir: string,
): Promise<string> {
  await buildExtension({ target, outdir, minify: true });
  const entries = await Promise.all(
    (await files(outdir)).map(
      async (file) => [relative(outdir, file), await readFile(file)] as [string, Uint8Array],
    ),
  );
  const path = join(zipDir, `unhooked-${target}-${pkg.version}.zip`);
  await writeFile(path, zip(entries));
  console.log(`✓ ${path} (${entries.length} files)`);
  return path;
}

if (import.meta.main) {
  const arg = process.argv[2] ?? "all";
  const targets: Target[] = arg === "all" ? ["chrome", "firefox", "safari"] : [arg as Target];
  for (const target of targets) await packageTarget(target, `dist/${target}`, "dist");
}
