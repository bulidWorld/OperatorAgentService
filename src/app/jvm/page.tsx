import { ApplicationMetricsPage } from "@/components/application-metrics";
import { getApplicationDeployments } from "@/lib/prometheus/application-deployments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载有 JVM 或 Python 指标的 Deployment 分组。
 * @returns 应用运行时 Deployment 清单页面。
 */
export default async function JvmPodsPage() {
  const deployments = await getApplicationDeployments();
  return <ApplicationMetricsPage title="应用运行时监控" description="按 Deployment 查看 JVM 与 Python 应用；进入 Deployment 可查看当前及历史 Pod 实例。" deployments={deployments} updatedAt={new Date().toISOString()} kind="jvm" />;
}
