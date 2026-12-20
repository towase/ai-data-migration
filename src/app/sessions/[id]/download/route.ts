import { getWorkflow } from "@/server/container";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const result = getWorkflow().exportCsv(id);
  if (!result.ok) {
    return new Response(result.error.message, {
      status: result.error.code === "not_found" ? 404 : 409,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const name = result.value.fileName.replace(/\.csv$/i, "") + "-converted.csv";
  return new Response(result.value.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="converted.csv"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
