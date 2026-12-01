/**
 * สร้าง data/freight.json จากรายงาน FWD
 * ใช้: node node_modules/jiti/bin/jiti.js scripts/build_freight.ts <air.xls> <ocean.xls> [summary1.txt summary2.txt ...]
 * (ไฟล์ .txt = JOB SUBMITTED SUMMARY ที่แปลงจาก PDF ด้วย `pdftotext -raw`)
 */
import fs from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { parseBookingRows, parseJobSummaryText, FreightRecord, JobSummaryRow } from "../src/lib/freight-parser";

const files = process.argv.slice(2);
const records: FreightRecord[] = [];
const statuses = new Map<string, JobSummaryRow>();

for (const f of files) {
  if (/\.txt$/i.test(f)) {
    parseJobSummaryText(fs.readFileSync(f, "utf-8")).forEach((v, k) => statuses.set(k, v));
    continue;
  }
  const wb = XLSX.read(fs.readFileSync(f), { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true });
  const { kind, records: recs } = parseBookingRows(rows);
  console.log(`${path.basename(f)}: ${kind} → ${recs.length} jobs`);
  records.push(...recs);
}

let matched = 0;
for (const r of records) {
  const st = statuses.get(r.jobNo);
  if (st) {
    r.status = st.status;
    if (st.customer) r.customer = st.customer;
    r.openDate = st.openDate;
    r.daysOpen = st.daysOpen;
    matched++;
  }
}
console.log(`status matched: ${matched}/${records.length} (summary rows: ${statuses.size})`);

const out = path.join(process.cwd(), "data", "freight.json");
fs.writeFileSync(out, JSON.stringify({ records, generatedAt: new Date().toISOString(), sources: files.map((f) => path.basename(f)) }, null, 1));
console.log("wrote", out);
