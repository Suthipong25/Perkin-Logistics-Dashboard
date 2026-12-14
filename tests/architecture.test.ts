/**
 * ทดสอบทิศทาง dependency ระหว่างชั้น (fail ทันทีเมื่อมีคน import ข้ามชั้นผิดทาง)
 *
 *   app (route/page) → server/services → server/repositories → lib (db, data-store)
 *            ↘                ↓                    ↓
 *                         domain  ←  components (UI)
 *
 * domain    : กฎธุรกิจล้วน — import ได้แค่ @/types และ @/domain (ห้าม pg, fs, next, react, lib, server, components)
 * server    : ห้าม import UI (@/components)
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../src");

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return filesUnder(full);
    return /\.(ts|tsx)$/.test(e.name) ? [full] : [];
  });
}

function importsOf(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const specs = Array.from(src.matchAll(/(?:import|export)[^;]*?from\s+["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)/g));
  return specs.map((m) => m[1] ?? m[2]);
}

function violations(layer: string, isAllowed: (spec: string) => boolean): string[] {
  return filesUnder(path.join(SRC, layer)).flatMap((file) =>
    importsOf(file)
      .filter((spec) => !isAllowed(spec))
      .map((spec) => `${path.relative(SRC, file).replace(/\\/g, "/")} → ${spec}`)
  );
}

describe("architecture: dependency direction", () => {
  it("domain imports only @/types and @/domain", () => {
    const allowed = (s: string) => s.startsWith("@/types/") || s.startsWith("@/domain/") || s.startsWith("./") || s.startsWith("../");
    expect(violations("domain", allowed)).toEqual([]);
  });

  it("server does not import UI components", () => {
    expect(violations("server", (s) => !s.startsWith("@/components"))).toEqual([]);
  });

  it("lib does not import UI components", () => {
    expect(violations("lib", (s) => !s.startsWith("@/components"))).toEqual([]);
  });
});
