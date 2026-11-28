import { z } from "zod";
import { isValidBBox, normalizeBBox } from "@/lib/geometry";
import type { Tx } from "../db";
import { writeAudit } from "./audit";

export const REGION_TYPES = ["question", "figure", "ocr_area"] as const;
export const FIGURE_KINDS = [
  "plane_geometry", "solid_geometry", "function_graph", "variation_table", "sign_table", "data_table",
  "chart", "flowchart", "math_illustration", "real_world_simulation", "photo",
] as const;

export const regionCreateSchema = z.object({
  pageId: z.string().uuid(),
  regionType: z.enum(REGION_TYPES),
  figureKind: z.enum(FIGURE_KINDS).nullable().optional(),
  label: z.string().trim().max(60).nullable().optional(),
  bbox: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).refine(isValidBBox, "Vùng chọn không hợp lệ"),
}).refine((v) => v.regionType === "figure" || !v.figureKind, { message: "Chỉ vùng hình vẽ mới có loại hình", path: ["figureKind"] });

export interface RegionRow {
  id: string;
  page_id: string;
  page_number: number;
  region_type: string;
  figure_kind: string | null;
  label: string | null;
  bbox: { x: number; y: number; w: number; h: number };
  source: string;
  verification_status: string;
  created_at: Date;
}

export async function listRegions(tx: Tx, examId: string): Promise<RegionRow[]> {
  const { rows } = await tx.query<RegionRow>(
    `SELECT r.id, r.page_id, p.page_number, r.region_type, r.figure_kind, r.label, r.bbox, r.source, r.verification_status, r.created_at
       FROM document_regions r JOIN exam_pages p ON p.id = r.page_id
      WHERE r.exam_id = $1 AND r.deleted_at IS NULL
      ORDER BY p.page_number, (r.bbox->>'y')::float, (r.bbox->>'x')::float`,
    [examId],
  );
  return rows;
}

export async function createRegion(tx: Tx, user: { id: string }, examId: string, input: z.infer<typeof regionCreateSchema>) {
  const page = await tx.query("SELECT 1 FROM exam_pages WHERE id = $1 AND exam_id = $2", [input.pageId, examId]);
  if (!page.rowCount) return null;
  const bbox = normalizeBBox(input.bbox);
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO document_regions (exam_id, page_id, owner_id, region_type, figure_kind, label, bbox, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'teacher') RETURNING id`,
    [examId, input.pageId, user.id, input.regionType, input.figureKind ?? null, input.label ?? null, JSON.stringify(bbox)],
  );
  await writeAudit(tx, {
    actorId: user.id, ownerId: user.id, action: "region.create", entityType: "document_region", entityId: rows[0].id,
    details: { regionType: input.regionType, figureKind: input.figureKind ?? null },
  });
  return rows[0].id;
}

export async function deleteRegion(tx: Tx, user: { id: string }, examId: string, regionId: string) {
  const { rowCount } = await tx.query(
    "UPDATE document_regions SET deleted_at = now() WHERE id = $1 AND exam_id = $2 AND deleted_at IS NULL",
    [regionId, examId],
  );
  if (rowCount) await writeAudit(tx, { actorId: user.id, ownerId: user.id, action: "region.delete", entityType: "document_region", entityId: regionId });
  return (rowCount ?? 0) > 0;
}
