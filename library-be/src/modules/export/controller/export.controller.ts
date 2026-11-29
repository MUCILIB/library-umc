import { type Request, type Response, type NextFunction } from "express";
import { exportService, type ExportFilter } from "../service/export.service";
import { BadRequestError } from "../../../exceptions/AppError";
import { buildExportFilename } from "../../../utils/filename";

function buildCatalogScopeParts(filter: ExportFilter): string[] {
  const scopeParts: string[] = [];
  if (filter.exportStatus === "unexported") scopeParts.push("belum-export");
  else if (filter.exportStatus === "exported") scopeParts.push("sudah-export");
  if (filter.facultyId) scopeParts.push(`fak-${filter.facultyId}`);
  if (filter.studyProgramId) scopeParts.push(`prodi-${filter.studyProgramId}`);
  if (filter.status) scopeParts.push(filter.status);
  return scopeParts;
}

function sendCsvDownload(res: Response, csv: string, filename: string) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.send(csv);
}

function parseFilter(query: Request["query"]): ExportFilter {
  if (query.format !== undefined && query.format !== "library" && query.format !== "slims") {
    throw new BadRequestError("format must be library or slims");
  }
  if (
    query.exportStatus !== undefined &&
    query.exportStatus !== "all" &&
    query.exportStatus !== "exported" &&
    query.exportStatus !== "unexported"
  ) {
    throw new BadRequestError("exportStatus must be all, exported, or unexported");
  }
  const parseNum = (val: unknown) => {
    if (val === undefined || val === null || val === "") return undefined;
    const n = Number(val);
    return isNaN(n) ? undefined : n;
  };
  const parseStr = (val: unknown) => {
    if (typeof val !== "string") return undefined;
    const s = val.trim();
    return s.length > 0 ? s : undefined;
  };

  return {
    format: query.format === "slims" ? "slims" : "library",
    facultyId: parseNum(query.facultyId),
    studyProgramId: parseNum(query.studyProgramId),
    categoryId: parseNum(query.categoryId),
    subject: parseStr(query.subject),
    status: parseStr(query.status),
    exportStatus:
      query.exportStatus === "exported" || query.exportStatus === "unexported"
        ? query.exportStatus
        : "all",
    delimiter: query.delimiter === "," ? "," : ";",
  };
}

export class ExportController {
  async exportBibliographies(req: Request, res: Response, next: NextFunction) {
    try {
      const filter = parseFilter(req.query);
      const csv = await exportService.exportBibliographies(filter);
      const filename = buildExportFilename({
        module: "bibliografi",
        format: filter.format || "library",
        scopeParts: buildCatalogScopeParts(filter),
        ext: "csv",
      });
      sendCsvDownload(res, csv, filename);
    } catch (error) { next(error); }
  }

  async exportBibliographiesPdf(req: Request, res: Response, next: NextFunction) {
    try {
      const filter = parseFilter(req.query);
      await exportService.exportBibliographiesPdf(res, filter);
    } catch (error) { next(error); }
  }

  async exportItems(req: Request, res: Response, next: NextFunction) {
    try {
      const filter = parseFilter(req.query);
      const csv = await exportService.exportItems(filter);
      const filename = buildExportFilename({
        module: "item",
        format: filter.format || "library",
        scopeParts: buildCatalogScopeParts(filter),
        ext: "csv",
      });
      sendCsvDownload(res, csv, filename);
    } catch (error) { next(error); }
  }

  async exportGuests(req: Request, res: Response, next: NextFunction) {
    try {
      const { startDate, endDate, dateFrom, dateTo, faculty, major, studyProgram, search } = req.query as Record<string, string>;
      const csv = await exportService.exportGuests({
        startDate: startDate || dateFrom,
        endDate: endDate || dateTo,
        faculty,
        major: major || studyProgram,
        search,
      });
      const filename = buildExportFilename({
        module: "kunjungan",
        format: "csv",
        scopeParts: [faculty, major || studyProgram],
        ext: "csv",
      });
      sendCsvDownload(res, csv, filename);
    } catch (error) { next(error); }
  }

  async exportLoans(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, startDate, endDate, loanDateFrom, loanDateTo, faculty, search, delimiter } = req.query as Record<string, string>;
      const studyProgramId = req.query.studyProgramId ? Number(req.query.studyProgramId) : undefined;
      const facultyId = req.query.facultyId ? Number(req.query.facultyId) : undefined;
      const csv = await exportService.exportLoans({
        status,
        startDate: startDate || loanDateFrom,
        endDate: endDate || loanDateTo,
        faculty,
        search,
        studyProgramId: isNaN(studyProgramId!) ? undefined : studyProgramId,
        facultyId: isNaN(facultyId!) ? undefined : facultyId,
        delimiter: delimiter === "," ? "," : ";",
      });
      const filename = buildExportFilename({
        module: "peminjaman",
        format: "csv",
        scopeParts: [status && status !== "all" ? status : undefined, faculty],
        ext: "csv",
      });
      sendCsvDownload(res, csv, filename);
    } catch (error) { next(error); }
  }

  async exportUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const { role, faculty, banned, search } = req.query as Record<string, string>;
      const csv = await exportService.exportUsers({
        role,
        faculty,
        banned: banned === "true" ? true : banned === "false" ? false : undefined,
        search,
      });
      const filename = buildExportFilename({
        module: "pengguna",
        format: "csv",
        scopeParts: [role && role !== "all" ? role : undefined, faculty],
        ext: "csv",
      });
      sendCsvDownload(res, csv, filename);
    } catch (error) { next(error); }
  }
}

export const exportController = new ExportController();
