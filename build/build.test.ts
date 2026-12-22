import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildExtension } from "../build.ts";
import { BUNDLES } from "./manifest.ts";

describe("production build", () => {
  it("wraps every content script in its own scope", async () => {
    // Scripts injected into one page share an isolated world; on x.com two of ours do. Minified
    // top-level names would overwrite each other without a wrapper.
    const outdir = await mkdtemp(join(tmpdir(), "unhooked-build-"));
    try {
      await buildExtension({ target: "chrome", outdir, minify: true });
      for (const bundle of Object.keys(BUNDLES)) {
        const code = await readFile(join(outdir, "sites", bundle, "content.js"), "utf8");
        expect(code.startsWith("(()=>{")).toBe(true);
        // A label only the popup shows: the whole control registry has come along with an import.
        expect(code, bundle).not.toContain("Hide sidebar distractions");
      }
      const manifest = JSON.parse(await readFile(join(outdir, "manifest.json"), "utf8"));
      for (const script of manifest.content_scripts)
        for (const file of [...script.js, ...(script.css ?? [])])
          expect(await Bun.file(join(outdir, file)).exists()).toBe(true);
    } finally {
      await rm(outdir, { recursive: true, force: true });
    }
  });

  it("keeps every page of its own off the network", async () => {
    const outdir = await mkdtemp(join(tmpdir(), "unhooked-build-"));
    try {
      await buildExtension({ target: "chrome", outdir, minify: true });
      const pages = [...new Bun.Glob("ui/*/index.html").scanSync(outdir)];
      expect(pages.length).toBeGreaterThan(4);
      for (const page of pages) {
        const html = await readFile(join(outdir, page), "utf8");
        const policy = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
        expect(policy, page).toBeDefined();
        const rules = new Map(
          policy!.split(";").map((rule) => {
            const [name, ...sources] = rule.trim().split(/\s+/);
            return [name!, sources] as const;
          }),
        );
        expect(rules.get("default-src"), page).toEqual(["'self'"]);
        expect(rules.get("connect-src"), page).toEqual(["'self'"]);
        // Pictures only from the extension or from data it holds, never from an address.
        for (const source of rules.get("img-src") ?? [])
          expect(source, page).toMatch(/^('self'|data:|blob:)$/);
        // And nothing in the page itself reaches past that.
        expect(html, page).not.toMatch(/(src|href)="(https?:)?\/\/(?!github\.com)/);
      }
    } finally {
      await rm(outdir, { recursive: true, force: true });
    }
  });
});
