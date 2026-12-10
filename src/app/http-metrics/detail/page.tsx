import Link from "next/link";
import { ArrowLeft, Activity } from "lucide-react";
import TimeSeriesChart from "@/components/time-series-chart";
import { getHttpRouteDetail } from "@/lib/prometheus/application-metrics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 HTTP 路由趋势详情。
 * @param props URL 查询参数。
 * @returns 指定路由的耗时趋势图表页面。
 */
export default async function HttpMetricRoutePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const filters = {
    target_namespace: typeof search.target_namespace === "string" ? search.target_namespace : "",
    target_service: typeof search.target_service === "string" ? search.target_service : "",
    path: typeof search.path === "string" ? search.path : "UNKNOWN",
    method: typeof search.method === "string" ? search.method : "",
  };
  const minutesValue = Number(search.minutes || 60);
  const minutes = [15, 60, 360, 1440].includes(minutesValue) ? minutesValue : 60;
  const detail = await getHttpRouteDetail(filters, minutes);
  const routeName = `${filters.method || "HTTP"} ${filters.path}`;
  const formatCount = (value: number) => Math.round(value).toLocaleString("zh-CN");
  const formatSeconds = (value: number) => `${value.toFixed(3)} 秒`;
  return <main className="content metrics-page">
    <Link href="/http-metrics" className="back-link"><ArrowLeft size={15} />返回 HTTP 指标</Link>
    <div className="page-heading metrics-heading"><div><div className="eyebrow">HTTP ROUTE DETAIL</div><h1>{routeName}</h1><p>{filters.target_namespace || "未知命名空间"} / {filters.target_service || "未知服务"} · 最近 {minutes} 分钟</p></div><span className="live-chip"><Activity size={14} /> 路由趋势</span></div>
    <section className="http-route-stats">
      <article><span>窗口请求数</span><b>{formatCount(detail.stats.totalRequests)}</b><small>最近 {minutes} 分钟</small></article>
      <article><span>正常请求（2xx）</span><b>{formatCount(detail.stats.normalRequests)}</b><small>平均 {formatSeconds(detail.stats.normalAverage)} · P95 {formatSeconds(detail.stats.normalP95)}</small></article>
      <article><span>错误请求（5xx）</span><b>{formatCount(detail.stats.errorRequests)}</b><small>平均 {formatSeconds(detail.stats.errorAverage)} · P95 {formatSeconds(detail.stats.errorP95)}</small></article>
    </section>
    <section className="route-detail-grid">
      <article className="panel"><TimeSeriesChart title="正常请求响应时间（2xx P95）" description="按时间展示 2xx 请求的 P95 响应时间，纵轴单位为秒。" series={detail.normalSeries} step={detail.step} unit="seconds" start={detail.start} end={detail.end} /></article>
      <article className="panel"><TimeSeriesChart title="5xx 请求响应时间（P95）" description="按时间展示 5xx 请求的 P95 响应时间，纵轴单位为秒。" series={detail.errorSeries} step={detail.step} unit="seconds" start={detail.start} end={detail.end} /></article>
    </section>
  </main>;
}
