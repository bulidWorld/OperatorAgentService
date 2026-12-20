import { ApplicationMetricsPage } from "@/components/application-metrics";
import { getApplicationPods } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载有 JVM 或 Python 指标的 Pod 列表。
 * @returns 应用运行时 Pod 清单页面。
 */
export default async function JvmPodsPage() {
  const result = await getApplicationPods();
  return <ApplicationMetricsPage title="应用运行时监控" description="查看 Prometheus 当前采集到 JVM 与 Python 指标的 Pod，进入实例查看运行状态、趋势和垃圾回收。" result={result} updatedAt={new Date().toISOString()} kind="jvm" />;
}
