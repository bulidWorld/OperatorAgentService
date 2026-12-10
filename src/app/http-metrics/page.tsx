import { ApplicationMetricsPage } from "@/components/application-metrics";
import { getHttpMetrics } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 HTTP 请求指标页面。
 * @returns 最近一小时 HTTP 请求指标统计页面。
 */
export default async function HttpMetricsPage() {
  const result = await getHttpMetrics(60);
  return <ApplicationMetricsPage title="HTTP 请求指标" description="网关代理请求量、平均耗时、P95 延迟及错误请求趋势，统计窗口为最近 60 分钟。" result={result} updatedAt={new Date().toISOString()} kind="http" />;
}
