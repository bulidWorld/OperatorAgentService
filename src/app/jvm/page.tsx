import { ApplicationMetricsPage } from "@/components/application-metrics";
import { getJvmPods } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载有 JVM 指标的 Pod 列表。
 * @returns JVM Pod 清单页面。
 */
export default async function JvmPodsPage() {
  const result = await getJvmPods();
  return <ApplicationMetricsPage title="JVM 指标监控" description="查看 Prometheus 当前采集到 JVM 指标的 Pod，并进入详情查看运行时统计。" result={result} updatedAt={new Date().toISOString()} kind="jvm" />;
}
