import { JvmDetailPage } from "@/components/application-metrics";
import { getJvmDetail } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载指定 JVM Pod 的详情指标。
 * @param props 路由参数及可选历史时间窗口。
 * @returns JVM 详情统计页面。
 */
export default async function JvmPodDetailPage({ params, searchParams }: { params: Promise<{ namespace: string; pod: string }>; searchParams: Promise<{ minutes?: string }> }) {
  const [{ namespace, pod }, search] = await Promise.all([params, searchParams]);
  const requested = Number(search.minutes || 60);
  const minutes = [15, 60, 360, 1440].includes(requested) ? requested : 60;
  const metrics = await getJvmDetail(decodeURIComponent(namespace), decodeURIComponent(pod), minutes);
  return <JvmDetailPage namespace={decodeURIComponent(namespace)} pod={decodeURIComponent(pod)} metrics={metrics.metrics} history={metrics.history} start={metrics.start} end={metrics.end} step={metrics.step} minutes={minutes} updatedAt={new Date().toISOString()} />;
}
