import Link from "next/link";
import { Activity, ArrowLeft, ChevronRight, Layers3 } from "lucide-react";
import HttpMetricsRangeSelect from "@/components/http-metrics-range-select";

type HttpRouteRow = {
  metric: Record<string, string>;
  min: number;
  max: number;
  p99: number;
  requests: number;
};

/** 渲染 HTTP 指标的服务卡片和接口列表。
 * @param props 当前时间范围、选中服务及 Prometheus 路由统计。
 * @returns 服务卡片页或指定服务的接口表格。
 */
export default function HttpMetricsBrowser({ rows, minutes, service, namespace }: {
  rows: HttpRouteRow[];
  minutes: number;
  service: string;
  namespace: string;
}) {
  const services = new Map<string, { name: string; namespace: string; routes: HttpRouteRow[] }>();
  rows.forEach((row) => {
    const name = row.metric.target_service || "未知服务";
    const targetNamespace = row.metric.target_namespace || "default";
    const key = `${targetNamespace}/${name}`;
    const entry = services.get(key) || { name, namespace: targetNamespace, routes: [] };
    entry.routes.push(row);
    services.set(key, entry);
  });
  const formatDuration = (seconds: number) => Number.isFinite(seconds) ? `${(seconds * 1000).toFixed(2)} ms` : "—";
  const selectedRoutes = rows.filter((row) =>
    (!service || row.metric.target_service === service) &&
    (!namespace || row.metric.target_namespace === namespace),
  );
  const rangeLabel = minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : `${minutes / 60} 小时`;
  return <main className="content metrics-page http-browser">
    <Link href="/" className="back-link"><ArrowLeft size={15} />返回监控</Link>
    <div className="page-heading metrics-heading">
      <div><div className="eyebrow">PROMETHEUS APPLICATION METRICS</div><h1>HTTP 请求指标 <span>{service ? "接口列表" : "目标服务"}</span></h1><p>最近 {rangeLabel}采集到的网关代理请求性能数据。</p></div>
      <HttpMetricsRangeSelect minutes={minutes} />
    </div>
    {service ? <>
      <Link href={`/http-metrics?minutes=${minutes}`} className="back-link"><ArrowLeft size={15} />所有目标服务</Link>
      <section className="panel resource-panel">
        <div className="panel-heading"><div><h2>{service}</h2><p className="http-range-caption">命名空间：{namespace || "全部"} · {selectedRoutes.length} 个接口</p></div><span className="count-pill">{selectedRoutes.length}</span></div>
        <div className="table-scroll"><table className="http-interface-table"><thead><tr><th>接口名称</th><th>方法</th><th>最长耗时</th><th>最短耗时</th><th>P99 耗时</th></tr></thead><tbody>
          {selectedRoutes.map((row) => {
            const filters = { target_namespace: row.metric.target_namespace || "", target_service: row.metric.target_service || "", path: row.metric.path || "UNKNOWN", method: row.metric.method || "" };
            const query = new URLSearchParams({ ...filters, minutes: String(minutes) });
            return <tr key={`${filters.target_namespace}/${filters.target_service}/${filters.path}/${filters.method}`}><td><Link className="http-route-link" href={`/http-metrics/detail?${query}`}><code>{filters.path}</code><ChevronRight size={14} /></Link></td><td><span className="http-method-pill">{filters.method || "HTTP"}</span></td><td>{formatDuration(row.max)}</td><td>{formatDuration(row.min)}</td><td>{formatDuration(row.p99)}</td></tr>;
          })}
        </tbody></table>{!selectedRoutes.length && <p className="empty">当前时间范围没有该服务的接口指标。</p>}</div>
      </section>
    </> : <>
      <div className="http-service-summary"><Activity size={18} /><span>目标服务</span><b>{services.size}</b><small>个服务 · {rows.length} 个接口</small></div>
      <section className="http-service-grid">
        {[...services.values()].map((target) => <Link className="http-service-card" key={`${target.namespace}/${target.name}`} href={`/http-metrics?${new URLSearchParams({ minutes: String(minutes), target_service: target.name, target_namespace: target.namespace })}`}>
          <div className="http-service-card-icon"><Layers3 size={19} /></div><div className="http-service-card-copy"><small>目标服务</small><h2>{target.name}</h2><span><i className="status-dot" />{target.namespace}</span></div><div className="http-service-route-count"><b>{target.routes.length}</b><small>监控接口</small></div><ChevronRight className="http-service-chevron" size={18} />
        </Link>)}
        {!services.size && <div className="panel http-service-empty"><Activity size={24} /><h2>暂无目标服务数据</h2><p>发生网关代理请求后，Prometheus 才会创建对应的接口时间序列。</p></div>}
      </section>
    </>}
  </main>;
}
