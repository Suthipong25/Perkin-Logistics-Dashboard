/**
 * Characterization tests: GET/PATCH /api/jobs/[jobNo]
 */
import crypto from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { JobRecord } from "@/types/dashboard";
import { jsonRequest, makeJob } from "../helpers";

const m = vi.hoisted(() => ({
  rows: [] as JobRecord[],
  first: null as JobRecord | null,
  dbRequired: true,
  updateDb: vi.fn(),
  updateLocal: vi.fn(),
}));

vi.mock("@/server/repositories", () => ({
  isDbRequired: () => m.dbRequired,
  jobsRepository: {
    findRowsByNo: async () => m.rows,
    findFirstByNo: async () => m.first,
    updateInDatabase: m.updateDb,
    updateInLocalMirror: m.updateLocal,
  },
}));
vi.mock("@/lib/api-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/api-auth")>()),
  requireApiAccess: async () => ({ ok: true, user: "tester" }),
}));
vi.mock("@/lib/activity-log", () => ({ withActivityLog: (_a: string, h: unknown) => h }));

import { GET, PATCH } from "@/app/api/jobs/[jobNo]/route";
type Handler = (r: NextRequest, c: { params: { jobNo: string } }) => Promise<Response>;
const run = async (h: unknown, req: NextRequest, jobNo: string) => {
  const res = await (h as Handler)(req, { params: { jobNo } });
  return { status: res.status, body: await res.json() };
};
const patch = (body: unknown, jobNo = "SHSI26110001") => run(PATCH, jsonRequest(`/api/jobs/${jobNo}`, body, "PATCH"), jobNo);

const job = makeJob({ id: "1", jobNo: "SHSI26110001", service: "SEA Import", sourceRow: 7, version: 3 } as never);

beforeEach(() => {
  m.rows = [job];
  m.first = job;
  m.dbRequired = true;
  m.updateDb.mockReset().mockResolvedValue(true);
  m.updateLocal.mockReset().mockReturnValue(null);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET", () => {
  it("returns first row by job number", async () => {
    const res = await run(GET, new NextRequest("http://localhost/api/jobs/SHSI26110001"), "SHSI26110001");
    expect(res).toMatchObject({ status: 200, body: { ok: true, job: { id: "1" } } });
  });

  it("selects row by ?id= among duplicates", async () => {
    m.rows = [job, makeJob({ id: "9", jobNo: "SHSI26110001" })];
    const res = await run(GET, new NextRequest("http://localhost/api/jobs/SHSI26110001?id=9"), "SHSI26110001");
    expect(res.body.job.id).toBe("9");
  });

  it("returns 404 when missing and 400 for a bad param", async () => {
    m.first = null;
    expect((await run(GET, new NextRequest("http://localhost/api/jobs/X"), "X")).status).toBe(404);
    expect((await run(GET, new NextRequest("http://localhost/api/jobs/x"), "%E0%A4%A")).status).toBe(400);
  });
});

describe("PATCH", () => {
  it("saves whitelisted fields only, bumps version", async () => {
    const res = await patch({ eta: "2026-11-09", cleared: true, customer: "HACK", status: "Completed" });
    expect(res.status).toBe(200);
    expect(m.updateDb).toHaveBeenCalledWith("SHSI26110001", { eta: "2026-11-09", cleared: true, version: 4 }, "1");
    expect(res.body).toMatchObject({ ok: true, syncedToDb: true, syncedViaN8n: false, version: 4 });
    expect(res.body.job).toMatchObject({ eta: "2026-11-09", cleared: true, customer: "ลูกค้าทดสอบ", version: 4 });
    expect(m.updateLocal).toHaveBeenCalledWith("SHSI26110001", { eta: "2026-11-09", cleared: true, version: 4 }, "1");
  });

  it("truncates strings to 1000 chars and accepts null", async () => {
    await patch({ remark: "ก".repeat(1500), bl: null });
    const sent = m.updateDb.mock.calls[0][1];
    expect(sent.remark).toHaveLength(1000);
    expect(sent.bl).toBeNull();
  });

  it("rejects wrong field types with 400", async () => {
    expect((await patch({ eta: 5 })).status).toBe(400);
    expect((await patch({ cleared: "yes" })).status).toBe(400);
    expect((await patch("x")).status).toBe(400);
    expect(m.updateDb).not.toHaveBeenCalled();
  });

  it("returns 404 when no rows, 409 when duplicates and no id", async () => {
    m.rows = [];
    expect((await patch({ eta: "2026-01-01" })).status).toBe(404);
    m.rows = [job, makeJob({ id: "9", jobNo: "SHSI26110001" })];
    expect((await patch({ eta: "2026-01-01" })).status).toBe(409);
    expect((await patch({ id: "9", eta: "2026-01-01" })).status).toBe(200);
    expect(m.updateDb.mock.calls[0][2]).toBe("9");
  });

  it("returns 500 when DB required and save fails; local mirror untouched", async () => {
    m.updateDb.mockResolvedValue(false);
    const res = await patch({ eta: "2026-11-09" });
    expect(res.status).toBe(500);
    expect(m.updateLocal).not.toHaveBeenCalled();
  });

  it("falls back to local mirror result when DB not required", async () => {
    m.dbRequired = false;
    m.updateDb.mockResolvedValue(false);
    m.updateLocal.mockReturnValue({ ...job, eta: "2026-11-09", fromMirror: true });
    const res = await patch({ eta: "2026-11-09" });
    expect(res.body).toMatchObject({ ok: true, syncedToDb: false, job: { fromMirror: true } });
  });

  it("sends signed n8n webhook when configured", async () => {
    vi.stubEnv("N8N_EDIT_WEBHOOK_URL", "https://n8n.test/webhook");
    vi.stubEnv("WEBHOOK_HMAC_SECRET", "test-secret");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const res = await patch({ eta: "2026-11-09" });
    expect(res.body.syncedViaN8n).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://n8n.test/webhook");
    const payload = JSON.parse(init.body);
    expect(payload).toMatchObject({ jobNo: "SHSI26110001", sourceSheet: "SEA Import", sourceRow: 7, expectedVersion: 3 });
    expect(payload.changes.eta).toBe("2026-11-09");
    expect(payload.excelColMap.eta).toBe("B");
    const sig = crypto.createHmac("sha256", "test-secret").update(init.body).digest("hex");
    expect(init.headers["X-Signature"]).toBe(sig);
  });

  it("reports syncedViaN8n=false when webhook throws", async () => {
    vi.stubEnv("N8N_EDIT_WEBHOOK_URL", "https://n8n.test/webhook");
    vi.stubEnv("WEBHOOK_HMAC_SECRET", "test-secret");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const res = await patch({ eta: "2026-11-09" });
    expect(res).toMatchObject({ status: 200, body: { syncedViaN8n: false } });
  });
});
