/**
 * อ่านข้อความจาก PDF เป็นบรรทัด (ใช้กับ JOB SUBMITTED SUMMARY ของระบบ Freight)
 * PDF ไม่มี "บรรทัด" ในตัว — มีแต่ชิ้นข้อความพร้อมพิกัด จึงต้องจัดกลุ่มเองตามแกน y แล้วเรียงตามแกน x
 */

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
}

/** รวมชิ้นข้อความที่อยู่ระดับเดียวกัน (ต่างกันไม่เกิน tolerance หน่วย) เป็นบรรทัดเดียว เรียงบนลงล่าง ซ้ายไปขวา */
export function itemsToLines(items: PdfTextItem[], tolerance = 2): string[] {
  const rows: { y: number; cells: PdfTextItem[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    let row = rows.find((r) => Math.abs(r.y - it.y) <= tolerance);
    if (!row) rows.push((row = { y: it.y, cells: [] }));
    row.cells.push(it);
  }
  // พิกัด PDF: y มากอยู่บน
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => r.cells.sort((a, b) => a.x - b.x).map((c) => c.str.trim()).join(" "));
}

/** อ่าน PDF ในเบราว์เซอร์ → ข้อความทุกหน้า คั่นบรรทัดด้วย \n (โหลด pdfjs เฉพาะตอนใช้) */
export async function readPdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  // โหลด worker เป็นโมดูลธรรมดา → pdfjs ใช้ globalThis.pdfjsWorker รันบน main thread
  // (Next 14 build ไฟล์ worker .mjs แบบแยกไม่ได้ — Terser ไม่รับ import/export ในไฟล์ asset)
  // @ts-expect-error ไฟล์ worker ไม่มี type declaration
  await import("pdfjs-dist/build/pdf.worker.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  try {
    const lines: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const { items } = await (await doc.getPage(p)).getTextContent();
      const parts: PdfTextItem[] = [];
      for (const it of items) {
        if ("str" in it) parts.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
      }
      lines.push(...itemsToLines(parts));
    }
    return lines.join("\n");
  } finally {
    await doc.destroy();
  }
}
