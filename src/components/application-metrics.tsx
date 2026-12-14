import Link from "next/link";
import { Activity, ArrowLeft, Boxes, ChevronRight, Gauge, MemoryStick, Search, Server, Users } from "lucide-react";
import type { ApplicationMetricResult } from "@/lib/prometheus/application-metrics";
import { JvmPodSearch } from "@/components/jvm-pod-search";
import TimeSeriesChart from "@/components/time-series-chart";
import JvmRangeSelect from "@/components/jvm-range-select";
import type { ChartSeries } from "@/lib/chart";
import HttpMetricsRangeSelect from "@/components/http-metrics-range-select";

/** 渲染 HTTP 指标概览或 JVM Pod 清单。
 * @param props 页面类型及服务端查询结果。
 * @returns 监控页面主体内容。
 */
export function ApplicationMetricsPage({ title, description, result, updatedAt, kind, minutes = 60 }: {
  title: string;
  description: string;
  result: ApplicationMetricResult[] | { rows?: ApplicationMetricResult[]; [key: string]: unknown } | { namespace: string; pod: string; heapUsed?: number; threads?: number }[];
  updatedAt: string;
  kind: "http" | "jvm";
  minutes?: number;
}) {
  const httpRows = (Array.isArray(result) ? result : (result as { rows?: ApplicationMetricResult[] }).rows || []) as ApplicationMetricResult[];
  const pods = result as { namespace: string; pod: string; heapUsed?: number; threads?: number }[];
  const formatBytes = (value: number) => value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(2)} GB` : `${(value / 1024 ** 2).toFixed(0)} MB`;
  return <main className="content metrics-page">
    <Link href="/" className="back-link"><ArrowLeft size={15} />返回监控</Link>
    <div className="page-heading metrics-heading"><div><div className="eyebrow">PROMETHEUS APPLICATION METRICS</div><h1>{title} <span>{kind === "http" ? "请求性能" : "Java 虚拟机"}</span></h1><p>{description}</p></div><span className="live-chip"><Activity size={14} /> 更新于 {new Date(updatedAt).toLocaleString("zh-CN")}</span></div>
    {kind === "http" ? <section className="panel resource-panel"><div className="panel-heading"><div><h2>HTTP 路由</h2><p className="http-range-caption">最近 {minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : `${minutes / 60} 小时`}内的请求路由</p></div><div className="http-metrics-actions"><HttpMetricsRangeSelect minutes={minutes} /><span className="count-pill">{httpRows.length}</span></div></div><div className="table-scroll"><table><thead><tr><th>目标命名空间</th><th>目标服务</th><th>路由</th><th>方法</th></tr></thead><tbody>{httpRows.map((row, index) => { const filters = { target_namespace: row.metric.target_namespace || "", target_service: row.metric.target_service || "", path: row.metric.path || "UNKNOWN", method: row.metric.method || "" }; const queryString = new URLSearchParams({ ...filters, minutes: String(minutes) }).toString(); return <tr key={index}><td>{filters.target_namespace || "—"}</td><td>{filters.target_service || "—"}</td><td><Link className="http-route-link" href={`/http-metrics/detail?${queryString}`}><code>{filters.path}</code><ChevronRight size={14} /></Link></td><td>{filters.method || "—"}</td></tr>; })}</tbody></table>{!httpRows.length && <p className="empty">当前窗口没有 HTTP 请求指标。发生代理请求后才会创建对应时间序列。</p>}</div></section> : <section className="jvm-list"><div className="jvm-list-heading"><div><div className="eyebrow">RUNNING INSTANCES</div><h2>Pod 实例 <span>{pods.length} 个实例</span></h2></div></div><JvmPodSearch>{pods.map((pod) => <Link data-jvm-pod={`${pod.pod} ${pod.namespace}`.toLowerCase()} className="jvm-row" key={`${pod.namespace}/${pod.pod}`} href={`/jvm/${encodeURIComponent(pod.namespace)}/${encodeURIComponent(pod.pod)}`}><span className="jvm-instance"><i><Boxes size={18} /></i><span><b>{pod.pod}</b><small>JVM 应用实例</small></span></span><span className="jvm-metric"><MemoryStick size={15} />{formatBytes(pod.heapUsed || 0)}</span><span className="jvm-metric"><Users size={15} />{pod.threads || 0}</span><span><em className="namespace">{pod.namespace}</em></span><ChevronRight className="jvm-chevron" size={17} /></Link>)}</JvmPodSearch><div className="jvm-list-footer"><span><i className="status-dot" /> 指标采集正常</span><span>数据来源 · Prometheus</span></div></section>}
  </main>;
}

/** 渲染单个 JVM Pod 的分组指标详情。
 * @param props Pod 信息、指标序列及刷新时间。
 * @returns JVM 详情页面。
 */
export function JvmDetailPage({ namespace, pod, metrics, history = {}, start, end, step, minutes = 60, updatedAt }: { namespace: string; pod: string; metrics: Record<string, ApplicationMetricResult[]>; history?: Record<string, ApplicationMetricResult[]>; start?: number; end?: number; step?: number; minutes?: number; updatedAt: string }) {
  const sumMetric = (name: string) => metrics[name]?.reduce((sum, sample) => sum + Number(sample.value?.[1] || 0), 0) || 0;
  const heap = sumMetric("堆内存使用");
  const threads = Number(metrics["线程总数"]?.[0]?.value?.[1] || 0);
  const classes = sumMetric("类加载数");
  const grouped = [["内存", ["堆内存使用", "堆内存提交", "Buffer 使用"]], ["运行时", ["线程总数", "守护线程", "峰值线程", "类加载数", "累计类卸载"]], ["垃圾回收", ["GC 停顿次数", "GC 停顿耗时", "GC 停顿最大值", "累计内存分配", "累计晋升内存", "GC CPU 占比", "GC 长期存活数据", "GC 老年代最大值", "GC 后内存使用率", "JIT 编译耗时"]], ["缓冲区", ["Buffer 数量", "Buffer 总容量"]]] as const;
  const formatMetric = (name: string, raw: number) => name.includes("内存") || name.includes("Buffer") || name.includes("分配") || name.includes("容量") ? `${(raw / 1024 / 1024).toFixed(1)} MB` : name.includes("耗时") ? `${raw.toFixed(3)} s` : name.includes("占比") || name.includes("使用率") ? `${(raw * 100).toFixed(1)}%` : Math.round(raw).toLocaleString("zh-CN");
  /** 聚合多个 JVM 指标池在同一时刻的采样值。
   * @param name 历史指标名称。
   * @returns 可供趋势图绘制的单条时间序列。
   */
  const aggregateSeries = (name: string): ChartSeries => {
    const points = new Map<number, number>();
    (history[name] || []).forEach((sample) => (sample.values || []).forEach(([time, value]) => points.set(time, (points.get(time) || 0) + Number(value))));
    return { name, points: [...points].map(([time, value]) => ({ time, value })).sort((a, b) => a.time - b.time) };
  };
  const heapTrend: ChartSeries[] = [aggregateSeries("堆内存使用"), aggregateSeries("堆内存提交")];
  const threadsTrend: ChartSeries[] = [aggregateSeries("线程总数")];
  const gcTrend: ChartSeries[] = [aggregateSeries("GC 停顿次数")];
  const gcDurationTrend: ChartSeries[] = [aggregateSeries("GC 停顿耗时")];
  const trendStart = start ?? Math.floor(Date.now() / 1000) - minutes * 60;
  const trendEnd = end ?? Math.floor(Date.now() / 1000);
  const trendStep = step ?? 30;
  return <main className="content jvm-detail"><Link href="/jvm" className="back-link"><ArrowLeft size={15} />所有实例</Link><div className="detail-title"><div className="eyebrow">JVM INSTANCE DETAIL</div><h1>{pod}</h1><div className="detail-meta"><span className="namespace">{namespace}</span><span><i className="status-dot" /> 正在采集</span></div></div><div className="jvm-kpis"><article><span>堆内存使用</span><b>{(heap / 1024 / 1024).toFixed(1)} <small>MB</small></b><MemoryStick size={18} /></article><article><span>活跃线程</span><b>{threads.toLocaleString("zh-CN")}</b><Users size={18} /></article><article><span>已加载类</span><b>{classes.toLocaleString("zh-CN")}</b><Boxes size={18} /></article></div><section className="jvm-trends"><div className="jvm-trends-heading"><div><div className="eyebrow">HISTORICAL TRENDS</div><h2>运行趋势</h2><p>Prometheus 历史采样 · {minutes < 60 ? `${minutes} 分钟` : minutes % 60 ? `${Math.floor(minutes / 60)} 小时` : `${minutes / 60} 小时`}</p></div><JvmRangeSelect minutes={minutes} /></div><div className="jvm-trend-grid"><article className="panel"><TimeSeriesChart series={heapTrend} step={trendStep} unit="bytes" title="堆内存" description="按时间展示堆内存已使用与已提交字节数。" start={trendStart} end={trendEnd} /></article><article className="panel"><TimeSeriesChart series={threadsTrend} step={trendStep} unit="number" title="活跃线程" description="JVM 当前存活线程数。" start={trendStart} end={trendEnd} /></article><article className="panel"><TimeSeriesChart series={gcTrend} step={trendStep} unit="number" title="GC 停顿次数" description="所选时间范围内累计 GC 停顿次数。" start={trendStart} end={trendEnd} /></article><article className="panel"><TimeSeriesChart series={gcDurationTrend} step={trendStep} unit="seconds" title="GC 停顿耗时" description="所选时间范围内累计 GC 停顿耗时。" start={trendStart} end={trendEnd} /></article></div></section>{grouped.map(([group, names]) => <section className="metric-section" key={group}><div className="metric-section-title"><h2>{group}</h2><span>当前指标 · 最近 {history[names[0]]?.[0]?.values?.length || 0} 个采样点</span></div><div className="metric-grid">{names.map((name) => { const samples = metrics[name] || []; const value = samples.reduce((sum, sample) => sum + Number(sample.value?.[1] || 0), 0); const labels = samples.length === 1 ? Object.entries(samples[0].metric).filter(([key]) => !["namespace", "pod", "__name__"].includes(key)).map(([key, label]) => `${key}: ${label}`).join(" · ") : samples.length ? `${samples.length} 个指标池合计` : ""; return <article className="metric-card" key={name}><span>{name}</span>{samples.length ? <div className="metric-value"><b>{formatMetric(name, value)}</b><small>{labels || "实例当前值"}</small></div> : <div className="metric-empty">暂时没有数据</div>}</article>; })}</div></section>)}<p className="updated-at"><Server size={14} /> 最近查询 {new Date(updatedAt).toLocaleString("zh-CN")}</p></main>;
}
