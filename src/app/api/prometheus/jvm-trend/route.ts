import { NextRequest, NextResponse } from "next/server";
import { getJvmTrend, getPythonTrend } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 查询单个 JVM 趋势图。
 * @param request 包含 namespace、pod、chart 和 minutes 参数的 GET 请求。
 * @returns 指定图表的序列数据；参数无效时返回 400。
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const namespace = params.get("namespace") || "";
  const pod = params.get("pod") || "";
  const chart = params.get("chart") || "";
  const kind = params.get("kind") === "python" ? "python" : "jvm";
  const minutes = Number(params.get("minutes") || 60);
  const allowedCharts = kind === "python" ? ["memory", "threads", "gcCount", "gcDuration", "loopLag"] : ["heap", "threads", "gcCount", "gcDuration"];
  if (!namespace || !pod || ![15, 60, 360, 1440].includes(minutes) || !allowedCharts.includes(chart)) {
    return NextResponse.json({ error: "无效的查询参数" }, { status: 400 });
  }
  try {
    const result = kind === "python" ? await getPythonTrend(namespace, pod, chart, minutes) : await getJvmTrend(namespace, pod, chart, minutes);
    return NextResponse.json({ result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Prometheus 查询失败" }, { status: 502 });
  }
}
