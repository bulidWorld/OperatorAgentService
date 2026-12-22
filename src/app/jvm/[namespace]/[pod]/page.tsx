import { JvmDetailPage } from "@/components/application-metrics";
import { getJvmDetail, getPythonDetail } from "@/lib/prometheus/application-metrics";
import { getApplicationPodLifecycle } from "@/lib/prometheus/application-deployments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载指定 JVM Pod 的详情指标。
 * @param props 路由参数及可选历史时间窗口。
 * @returns JVM 详情统计页面。
 */
export default async function JvmPodDetailPage({ params, searchParams }: { params: Promise<{ namespace: string; pod: string }>; searchParams: Promise<{ minutes?: string; kind?: string }> }) {
  const [{ namespace, pod }, search] = await Promise.all([params, searchParams]);
  const requested = Number(search.minutes || 60);
  const minutes = [15, 60, 360, 1440].includes(requested) ? requested : 60;
  const kind = search.kind === "python" ? "python" : "jvm";
  const decodedNamespace = decodeURIComponent(namespace);
  const decodedPod = decodeURIComponent(pod);
  const lifecycle = await getApplicationPodLifecycle(decodedNamespace, decodedPod, kind);
  const endAt = lifecycle.active ? undefined : lifecycle.endedAt ?? undefined;
  const metrics = kind === "python"
    ? await getPythonDetail(decodedNamespace, decodedPod, minutes, endAt)
    : await getJvmDetail(decodedNamespace, decodedPod, minutes, endAt);
  return <JvmDetailPage kind={kind} namespace={decodedNamespace} pod={decodedPod} metrics={metrics.metrics} history={metrics.history} lifecycle={lifecycle} start={metrics.start} end={metrics.end} step={metrics.step} minutes={minutes} updatedAt={new Date().toISOString()} />;
}
