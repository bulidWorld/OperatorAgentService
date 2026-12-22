import { NextRequest, NextResponse } from "next/server";
import { getDatabaseTrend } from "@/lib/prometheus/data-monitor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 校验时间范围并返回 PostgreSQL 指标趋势。
 * @param request 包含 start、end Unix 秒参数的 GET 请求。
 * @returns 数据库趋势数据；时间范围无效时返回 400，查询失败时返回 502。
 */
export async function GET(request: NextRequest) {
  const now = Math.floor(Date.now() / 1000);
  const start = Number(request.nextUrl.searchParams.get("start"));
  const end = Number(request.nextUrl.searchParams.get("end"));
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > now + 60 || end - start > 7 * 86400) {
    return NextResponse.json({ error: "时间范围无效；最多支持最近 7 天" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getDatabaseTrend(Math.floor(start), Math.floor(end)));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Prometheus 查询失败" }, { status: 502 });
  }
}
