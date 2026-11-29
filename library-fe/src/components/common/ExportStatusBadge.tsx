import { CheckCircle2, Clock } from "lucide-react";
import { formatDateTimeID } from "@/utils/format";

export interface ExportStatusBadgeProps {
  lastExportedAt?: string | null;
  exportCount?: number;
}

export function ExportStatusBadge({
  lastExportedAt,
  exportCount = 0,
}: ExportStatusBadgeProps) {
  const isExported = Boolean(lastExportedAt) || exportCount > 0;
  const formattedTime = formatDateTimeID(lastExportedAt);

  if (isExported) {
    const countSuffix = exportCount > 1 ? ` (${exportCount}x)` : "";
    return (
      <span
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
        title={
          formattedTime
            ? `Terakhir di-export: ${formattedTime} WIB`
            : "Sudah pernah di-export"
        }
      >
        <CheckCircle2 className="size-2.5 shrink-0" />
        <span>
          Sudah Export{countSuffix}
          {formattedTime ? ` · ${formattedTime}` : ""}
        </span>
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 rounded border border-amber-200/70 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-300"
      title="Koleksi ini belum pernah di-export"
    >
      <Clock className="size-2.5 shrink-0" />
      <span>Belum Export</span>
    </span>
  );
}

export default ExportStatusBadge;
