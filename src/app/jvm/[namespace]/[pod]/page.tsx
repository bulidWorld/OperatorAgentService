import { JvmDetailPage } from "@/components/application-metrics";
import { getJvmDetail, getPythonDetail } from "@/lib/prometheus/application-metrics";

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
  const metrics = kind === "python" ? await getPythonDetail(decodeURIComponent(namespace), decodeURIComponent(pod), minutes) : await getJvmDetail(decodeURIComponent(namespace), decodeURIComponent(pod), minutes);
  return <JvmDetailPage kind={kind} namespace={decodeURIComponent(namespace)} pod={decodeURIComponent(pod)} metrics={metrics.metrics} history={metrics.history} start={metrics.start} end={metrics.end} step={metrics.step} minutes={minutes} updatedAt={new Date().toISOString()} />;
}
