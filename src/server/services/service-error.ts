/**
 * ข้อผิดพลาดที่ service ตั้งใจส่งกลับให้ผู้ใช้ (validation, สิทธิ์, บันทึกไม่สำเร็จ)
 *
 * เก็บ HTTP status ไว้ในตัว error เลย เพราะ service ทุกตัวในระบบถูกเรียกจาก API route เท่านั้น
 * ถ้าวันหนึ่งมีผู้เรียกแบบอื่น (cron, CLI) ค่อยเปลี่ยนเป็นรหัส error แล้วให้ route แปลงเป็น status
 */
export class ServiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** ฟิลด์เพิ่มเติมที่ต้องส่งไปกับ response เช่น failedFiles */
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

/** แปลงเป็น body ตามรูปแบบเดิมของ API: { ok: false, error, ...extra } */
export const toErrorBody = (err: ServiceError) => ({ ok: false as const, error: err.message, ...err.extra });
