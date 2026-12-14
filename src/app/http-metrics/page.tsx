import { ApplicationMetricsPage } from "@/components/application-metrics";
import { getHttpMetrics } from "@/lib/prometheus/application-metrics";
import HttpMetricsRangeSelect from "@/components/http-metrics-range-select";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 HTTP 请求指标页面。
 * @returns 最近一小时 HTTP 请求指标统计页面。
 */
export default async function HttpMetricsPage({ searchParams }: { searchParams: Promise<{ minutes?: string }> }) {
  const params = await searchParams;
  const requested = Number(params.minutes || 60);
  const minutes = [60, 360, 1440, 10080].includes(requested) ? requested : 60;
  const result = await getHttpMetrics(minutes);
  const label = minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : `${minutes / 60} 小时`;
  return <ApplicationMetricsPage title="HTTP 请求指标" description={`网关代理请求量、平均耗时、P95 延迟及错误请求趋势，统计窗口为最近 ${label}。`} result={result} updatedAt={new Date().toISOString()} kind="http" minutes={minutes} />;
}
