/**
 * โครงหน้าระหว่างรอข้อมูล (skeleton) — ไม่มี state / hook จึงใช้ได้ทั้งฝั่ง server (Suspense fallback ใน page.tsx)
 * และฝั่ง client (หน้าที่รอข้อมูลชุดที่โหลดทีหลัง)
 */

function Bar({ className = "" }: { className?: string }) {
  return <div className={`rounded bg-slate-200/80 animate-pulse ${className}`} />;
}

/** โครงตาราง: แถบเครื่องมือ + หัวตาราง + แถวข้อมูล */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-label="กำลังโหลดข้อมูล"
      className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden"
    >
      <div className="flex items-center gap-3 p-4 border-b border-slate-100">
        <Bar className="h-9 w-64" />
        <Bar className="h-9 w-28" />
        <Bar className="h-9 w-28 ml-auto" />
      </div>
      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/60">
        <Bar className="h-3.5 w-full" />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5 border-b border-slate-100 last:border-0">
          <Bar className="h-3.5 w-28" />
          <Bar className="h-3.5 w-12" />
          <Bar className="h-3.5 flex-1" />
          <Bar className="h-3.5 w-24" />
          <Bar className="h-5 w-20 rounded-full" />
        </div>
      ))}
      <span className="sr-only">กำลังโหลดข้อมูล...</span>
    </div>
  );
}

/** โครงหน้า Dashboard ทั้งหน้า: เมนูด้านซ้าย + การ์ด KPI + กราฟ + ตาราง */
export function DashboardSkeleton() {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] bg-[#f5f6f8]">
      <aside className="hidden lg:flex flex-col h-screen sticky top-0 bg-[#071a2f] p-5 gap-3" aria-hidden>
        <div className="h-10 w-36 rounded-[7px] bg-white/90" />
        <div className="h-3 w-44 rounded bg-white/10 mb-6" />
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="h-9 rounded-lg bg-white/[0.06] animate-pulse" />
        ))}
      </aside>
      <main className="p-4 lg:p-8 max-w-[1600px] w-full mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Bar className="h-6 w-64" />
            <Bar className="h-3.5 w-80" />
          </div>
          <Bar className="h-9 w-32" />
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200/90 p-5 space-y-3 shadow-xs">
              <Bar className="h-3.5 w-24" />
              <Bar className="h-8 w-20" />
              <Bar className="h-3 w-32" />
            </div>
          ))}
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs">
          <Bar className="h-4 w-56 mb-5" />
          <div className="flex items-end gap-2 h-48">
            {[40, 65, 50, 80, 55, 90, 70, 60, 85, 45, 75, 95].map((h, i) => (
              <div key={i} className="flex-1 rounded-t bg-slate-200/80 animate-pulse" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <TableSkeleton rows={5} />
        <p role="status" className="sr-only">
          กำลังโหลดข้อมูล...
        </p>
      </main>
    </div>
  );
}
