import { NextRequest, NextResponse } from "next/server";
import { getHttpMetrics, getJvmDetail, getJvmPods } from "@/lib/prometheus/application-metrics";
import { errorLog, httpLog } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 处理 HTTP/JVM 指标 API 请求。
 * @param request 当前 GET 请求。
 * @returns 经 OpenAPI 定义的指标数据，参数错误返回 400，Prometheus 错误返回 502。
 */
export async function GET(request: NextRequest) {
  const started = performance.now();
  const type = request.nextUrl.searchParams.get("type");
  const namespace = request.nextUrl.searchParams.get("namespace") || "";
  const pod = request.nextUrl.searchParams.get("pod") || "";
  const minutes = Number(request.nextUrl.searchParams.get("minutes") || 60);
  let status = 200;
  try {
    if (!(["http", "jvm"].includes(type || "") && [15, 60, 360, 1440].includes(minutes))) {
      status = 400;
      return NextResponse.json({ error: "无效的查询参数" }, { status });
    }
    let result;
    if (type === "http") result = await getHttpMetrics(minutes);
    else if (pod && namespace) result = await getJvmDetail(namespace, pod, minutes);
    else result = await getJvmPods();
    return NextResponse.json({ result, updatedAt: new Date().toISOString() });
  } catch (error) {
    status = 502;
    errorLog("application.metrics.failed", error, { type, namespace, pod });
    return NextResponse.json({ error: error instanceof Error ? error.message : "Prometheus 查询失败" }, { status });
  } finally {
    httpLog("request.completed", { direction: "inbound", method: request.method, path: request.nextUrl.pathname, durationMs: Math.round(performance.now() - started), status });
  }
}
