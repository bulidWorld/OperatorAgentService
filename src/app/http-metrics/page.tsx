import { getHttpMetrics } from "@/lib/prometheus/application-metrics";
import HttpMetricsBrowser from "@/components/http-metrics-browser";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 HTTP 请求指标页面。
 * @returns 最近一小时 HTTP 请求指标统计页面。
 */
export default async function HttpMetricsPage({ searchParams }: { searchParams: Promise<{ minutes?: string; target_service?: string; target_namespace?: string }> }) {
  const params = await searchParams;
  const requested = Number(params.minutes || 60);
  const minutes = [60, 360, 1440, 10080].includes(requested) ? requested : 60;
  const result = await getHttpMetrics(minutes);
  const selectedService = typeof params.target_service === "string" ? params.target_service : "";
  const selectedNamespace = typeof params.target_namespace === "string" ? params.target_namespace : "";
  return <HttpMetricsBrowser rows={result.rows} minutes={minutes} service={selectedService} namespace={selectedNamespace} />;
}
