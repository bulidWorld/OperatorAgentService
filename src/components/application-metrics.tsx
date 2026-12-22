import Link from "next/link";
import { Activity, ArrowLeft, Boxes, ChevronRight, Gauge, MemoryStick, Server, Users } from "lucide-react";
import type { ApplicationMetricResult } from "@/lib/prometheus/application-metrics";
import type { ApplicationDeployment } from "@/lib/prometheus/application-deployments";
import JvmTrendPanel from "@/components/jvm-trend-panel";
import type { ChartSeries } from "@/lib/chart";
import HttpMetricsRangeSelect from "@/components/http-metrics-range-select";

/** 渲染 HTTP 指标概览或 JVM Pod 清单。
 * @param props 页面类型及服务端查询结果。
 * @returns 监控页面主体内容。
 */
export function ApplicationMetricsPage({ title, description, result = [], deployments = [], updatedAt, kind, minutes = 60 }: {
  title: string;
  description: string;
  result?: ApplicationMetricResult[] | { rows?: ApplicationMetricResult[]; [key: string]: unknown };
  deployments?: ApplicationDeployment[];
  updatedAt: string;
  kind: "http" | "jvm";
  minutes?: number;
}) {
  const httpRows = (Array.isArray(result) ? result : (result as { rows?: ApplicationMetricResult[] }).rows || []) as ApplicationMetricResult[];
  return <main className="content metrics-page">
    <Link href="/" className="back-link"><ArrowLeft size={15} />返回监控</Link>
    <div className="page-heading metrics-heading"><div><div className="eyebrow">PROMETHEUS APPLICATION METRICS</div><h1>{title} <span>{kind === "http" ? "请求性能" : "JVM 与 Python"}</span></h1><p>{description}</p></div><span className="live-chip"><Activity size={14} /> 更新于 {new Date(updatedAt).toLocaleString("zh-CN")}</span></div>
    {kind === "http" ? <section className="panel resource-panel"><div className="panel-heading"><div><h2>HTTP 路由</h2><p className="http-range-caption">最近 {minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : `${minutes / 60} 小时`}内的请求路由</p></div><div className="http-metrics-actions"><HttpMetricsRangeSelect minutes={minutes} /><span className="count-pill">{httpRows.length}</span></div></div><div className="table-scroll"><table><thead><tr><th>目标命名空间</th><th>目标服务</th><th>路由</th><th>方法</th></tr></thead><tbody>{httpRows.map((row, index) => { const filters = { target_namespace: row.metric.target_namespace || "", target_service: row.metric.target_service || "", path: row.metric.path || "UNKNOWN", method: row.metric.method || "" }; const queryString = new URLSearchParams({ ...filters, minutes: String(minutes) }).toString(); return <tr key={index}><td>{filters.target_namespace || "—"}</td><td>{filters.target_service || "—"}</td><td><Link className="http-route-link" href={`/http-metrics/detail?${queryString}`}><code>{filters.path}</code><ChevronRight size={14} /></Link></td><td>{filters.method || "—"}</td></tr>; })}</tbody></table>{!httpRows.length && <p className="empty">当前窗口没有 HTTP 请求指标。发生代理请求后才会创建对应时间序列。</p>}</div></section> : <section className="jvm-list"><div className="jvm-list-heading"><div><div className="eyebrow">APPLICATION DEPLOYMENTS</div><h2>Deployment <span>{deployments.length} 个工作负载</span></h2></div></div><div className="jvm-deployment-table-head"><span>Deployment / 运行时</span><span>Pod 实例</span><span>激活状态</span><span>命名空间</span><span></span></div><div className="jvm-deployment-rows">{deployments.map((deployment) => { const activeCount = deployment.instances.filter((instance) => instance.active).length; const kinds = [...new Set(deployment.instances.map((instance) => instance.kind))]; return <Link className="jvm-deployment-row" key={`${deployment.namespace}/${deployment.name}`} href={`/jvm/${encodeURIComponent(deployment.namespace)}/deployments/${encodeURIComponent(deployment.name)}`}><span className="jvm-instance"><i><Boxes size={18} /></i><span><b>{deployment.name}</b><small>{kinds.map((value) => value === "python" ? "Python" : "JVM").join(" / ")} Deployment</small></span></span><span className="deployment-instance-count">{deployment.instances.length} 个实例</span><span className="deployment-active-count">{activeCount} 个激活</span><span><em className="namespace">{deployment.namespace}</em></span><ChevronRight className="jvm-chevron" size={17} /></Link>; })}{!deployments.length && <p className="empty">Prometheus 保留范围内没有可识别的 JVM 或 Python Deployment。</p>}</div><div className="jvm-list-footer"><span><i className="status-dot" /> 当前和历史应用实例</span><span>历史范围 · 最近 30 天 · 数据来源 · Prometheus</span></div></section>}
  </main>;
}

/** 格式化 Pod 生命周期时间，统一使用上海时区。
 * @param timestamp Unix 时间戳秒数；不存在时可传 null。
 * @returns 可读的本地日期和时间，或短横线。
 */
function formatLifecycleTime(timestamp: number | null) {
  return timestamp === null ? "—" : new Date(timestamp * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
}

/** 渲染单个 Deployment 下的当前及历史 Pod 实例列表。
 * @param props Deployment 及其应用实例生命周期数据。
 * @returns 可进入具体 Pod 图表页面的实例列表。
 */
export function ApplicationDeploymentPage({ deployment, updatedAt }: { deployment: ApplicationDeployment | null; updatedAt: string }) {
  return <main className="content metrics-page"><Link href="/jvm" className="back-link"><ArrowLeft size={15} />返回 Deployment 列表</Link>
    <div className="page-heading metrics-heading"><div><div className="eyebrow">DEPLOYMENT POD INSTANCES</div><h1>{deployment?.name || "Deployment 不存在"} <span>{deployment?.namespace || ""}</span></h1><p>当前实例和 Prometheus 保留的历史实例；选择 Pod 查看运行指标和趋势。</p></div><span className="live-chip"><Activity size={14} /> 更新于 {new Date(updatedAt).toLocaleString("zh-CN")}</span></div>
    {!deployment ? <section className="jvm-list"><p className="empty">最近 30 天没有找到该 Deployment 的应用指标。</p></section> : <section className="jvm-list"><div className="jvm-list-heading"><div><div className="eyebrow">CURRENT AND HISTORICAL</div><h2>Pod 实例 <span>{deployment.instances.length} 个</span></h2></div></div>
      <div className="jvm-instance-table-head"><span>Pod 实例 / 运行时</span><span>启动时间</span><span>结束时间</span><span>激活状态</span><span></span></div>
      <div className="jvm-instance-rows">{deployment.instances.map((instance) => <Link className="jvm-instance-row" key={`${instance.namespace}/${instance.pod}`} href={`/jvm/${encodeURIComponent(instance.namespace)}/${encodeURIComponent(instance.pod)}?kind=${instance.kind}`}><span className="jvm-instance"><i className={instance.kind === "python" ? "python-instance-icon" : ""}><Boxes size={18} /></i><span><b>{instance.pod}</b><small>{instance.kind === "python" ? "Python 应用实例" : "JVM 应用实例"}</small></span></span><span>{formatLifecycleTime(instance.startedAt)}</span><span>{instance.active ? "—" : instance.endedAt === null ? "未知" : formatLifecycleTime(instance.endedAt)}</span><span><i className={`instance-state ${instance.active ? "active" : "inactive"}`} />{instance.active ? "激活中" : "未激活"}</span><ChevronRight className="jvm-chevron" size={17} /></Link>)}
        {!deployment.instances.length && <p className="empty">该 Deployment 暂无应用实例。</p>}</div>
      <div className="jvm-list-footer"><span><i className="status-dot" /> 生命周期时间来自 Kubernetes / Prometheus</span><span>未激活实例结束时间按最后一次指标采集估算 · 历史范围 30 天</span></div></section>}
  </main>;
}

/** 渲染单个 JVM Pod 的分组指标详情。
 * @param props Pod 信息、指标序列及刷新时间。
 * @returns JVM 详情页面。
 */
export function JvmDetailPage({ kind = "jvm", namespace, pod, metrics, history = {}, lifecycle, start, end, step, minutes = 60, updatedAt }: { kind?: "jvm" | "python"; namespace: string; pod: string; metrics: Record<string, ApplicationMetricResult[]>; history?: Record<string, ApplicationMetricResult[]>; lifecycle?: { startedAt: number | null; endedAt: number | null; active: boolean }; start?: number; end?: number; step?: number; minutes?: number; updatedAt: string }) {
  const python = kind === "python";
  const titleKind = python ? "Python" : "JVM";
  const memoryName = python ? "进程 RSS 内存" : "堆内存使用";
  const threadName = python ? "活动线程" : "线程总数";
  const memory = metrics[memoryName]?.reduce((sum, sample) => sum + Number(sample.value?.[1] || 0), 0) || 0;
  const threads = Number(metrics[threadName]?.[0]?.value?.[1] || 0);
  const classCount = Number(metrics["类加载数"]?.[0]?.value?.[1] || 0);
  const groups: [string, string[]][] = python ? [
    ["进程与资源", ["进程 RSS 内存", "进程虚拟内存", "CPU 使用率", "打开文件描述符", "文件描述符上限", "进程运行时间"]],
    ["运行时状态", ["活动线程", "Asyncio 活动任务", "事件循环延迟"]],
    ["垃圾回收", ["GC 次数", "GC 回收对象", "GC 不可回收对象", "GC 停顿次数", "GC 停顿耗时"]],
  ] : [
    ["内存", ["堆内存使用", "堆内存提交", "Buffer 使用"]],
    ["运行时", ["线程总数", "守护线程", "峰值线程", "类加载数", "累计类卸载"]],
    ["垃圾回收", ["GC 停顿次数", "GC 停顿耗时", "GC 停顿最大值", "累计内存分配", "累计晋升内存", "GC CPU 占比", "GC 长期存活数据", "GC 老年代最大值", "GC 后内存使用率", "JIT 编译耗时"]],
    ["缓冲区", ["Buffer 数量", "Buffer 总容量"]],
  ];
  /** 将 Prometheus 内存样本转换为 MB 显示值。
   * @param value 原始字节数。
   * @returns 保留一位小数的 MB 字符串。
   */
  const formatBytes = (value: number) => `${(value / 1024 / 1024).toFixed(1)} MB`;
  /** 按指标语义格式化实时数值。
   * @param name 指标名称。
   * @param value 当前数值。
   * @returns 带单位的展示文本。
   */
  const formatMetric = (name: string, value: number) => {
    if (name.includes("内存") || name.includes("Buffer") || name.includes("分配") || name.includes("容量")) return formatBytes(value);
    if (name.includes("耗时") || name.includes("延迟") || name.includes("最大值")) return `${value.toFixed(3)} s`;
    if (name.includes("CPU 使用率")) return `${value.toFixed(1)}%`;
    if (name.includes("运行时间")) return `${(value / 3600).toFixed(1)} 小时`;
    return Math.round(value).toLocaleString("zh-CN");
  };
  /** 合并多指标池的历史值，生成趋势图数据。
   * @param name 历史指标名称。
   * @returns 按时间排序的图表序列。
   */
  const aggregateSeries = (name: string): ChartSeries => {
    const points = new Map<number, number>();
    (history[name] || []).forEach(sample => (sample.values || []).forEach(([time, value]) => points.set(time, (points.get(time) || 0) + Number(value))));
    return { name, points: [...points].map(([time, value]) => ({ time, value })).sort((a, b) => a.time - b.time) };
  };
  const trendStart = start ?? Math.floor(Date.now() / 1000) - minutes * 60;
  const trendEnd = end ?? Math.floor(Date.now() / 1000);
  const trendStep = step ?? 30;
  const charts = python ? [
    { chart: "memory", title: "进程内存", description: "进程 RSS 与虚拟内存使用趋势。", unit: "bytes" as const, series: [aggregateSeries("进程 RSS 内存"), aggregateSeries("进程虚拟内存")] },
    { chart: "threads", title: "线程与任务", description: "Python 活动线程和 asyncio 任务数量。", unit: "number" as const, series: [aggregateSeries("活动线程"), aggregateSeries("Asyncio 活动任务")] },
    { chart: "gcCount", title: "GC 停顿次数", description: "每个 step 采样窗口内 GC 停顿次数；Prometheus 根据累计计数器变化估算。", unit: "number" as const, series: [aggregateSeries("GC 停顿次数")] },
    { chart: "gcDuration", title: "GC 停顿耗时", description: "每个 step 采样窗口内 GC 累计停顿耗时；Prometheus 根据累计耗时计数器变化估算。", unit: "seconds" as const, series: [aggregateSeries("GC 停顿耗时")] },
    { chart: "loopLag", title: "事件循环延迟", description: "事件循环采样唤醒的延迟时间。", unit: "seconds" as const, series: [aggregateSeries("事件循环延迟")] },
  ] : [
    { chart: "heap", title: "堆内存", description: "按时间展示堆内存已使用与已提交字节数。", unit: "bytes" as const, series: [aggregateSeries("堆内存使用"), aggregateSeries("堆内存提交")] },
    { chart: "threads", title: "活跃线程", description: "JVM 当前存活线程数。", unit: "number" as const, series: [aggregateSeries("线程总数")] },
    { chart: "gcCount", title: "GC 停顿次数", description: "每个 step 采样窗口内 GC 停顿次数；Prometheus 根据累计计数器变化估算。", unit: "number" as const, series: [aggregateSeries("GC 停顿次数")] },
    { chart: "gcDuration", title: "GC 停顿耗时", description: "每个 step 采样窗口内 GC 累计停顿耗时；Prometheus 根据累计耗时计数器变化估算。", unit: "seconds" as const, series: [aggregateSeries("GC 停顿耗时")] },
  ];
  return <main className="content jvm-detail"><Link href="/jvm" className="back-link"><ArrowLeft size={15} />返回 Deployment 列表</Link><div className="detail-title"><div className="eyebrow">{titleKind.toUpperCase()} INSTANCE DETAIL</div><h1>{pod}</h1><div className="detail-meta"><span className="namespace">{namespace}</span><span><i className={`status-dot ${lifecycle?.active ? "" : "bad"}`} />{lifecycle?.active ? "激活中" : "未激活"}</span><span className={`runtime-tag ${kind}`}>{titleKind} 应用实例</span><span>启动时间 · {formatLifecycleTime(lifecycle?.startedAt ?? null)}</span><span>结束时间 · {lifecycle?.active ? "—" : lifecycle?.endedAt == null ? "未知" : formatLifecycleTime(lifecycle.endedAt)}</span></div></div><div className="jvm-kpis"><article><span>{python ? "进程 RSS 内存" : "堆内存使用"}</span><b>{formatBytes(memory)}</b><MemoryStick size={18} /></article><article><span>{python ? "活动线程" : "活跃线程"}</span><b>{threads.toLocaleString("zh-CN")}</b><Users size={18} /></article><article><span>{python ? "Asyncio 活动任务" : "已加载类"}</span><b>{python ? Number(metrics["Asyncio 活动任务"]?.[0]?.value?.[1] || 0).toLocaleString("zh-CN") : classCount.toLocaleString("zh-CN")}</b><Boxes size={18} /></article></div><section className="jvm-trends"><div className="jvm-trends-heading"><div><div className="eyebrow">HISTORICAL TRENDS</div><h2>运行趋势</h2><p>{lifecycle && !lifecycle.active ? "历史实例图表定位在最后一次采集时间附近；每张图可独立调整查询范围。" : "每张图可独立选择时间范围并查询。"}</p></div></div><div className="jvm-trend-grid">{charts.map(item => <JvmTrendPanel key={item.chart} namespace={namespace} pod={pod} kind={kind} chart={item.chart} minutes={minutes} title={item.title} description={item.description} unit={item.unit} step={trendStep} start={trendStart} end={trendEnd} fixedEnd={lifecycle && !lifecycle.active ? trendEnd : undefined} series={item.series} />)}</div></section>{groups.map(([group, names]) => <section className="metric-section" key={group}><div className="metric-section-title"><h2>{group}</h2><span>{lifecycle && !lifecycle.active ? "历史指标" : "当前指标"} · {history[names[0]]?.[0]?.values?.length || 0} 个采样点</span></div><div className="metric-grid">{names.map(name => { const samples = metrics[name] || []; const value = samples.reduce((sum, sample) => sum + Number(sample.value?.[1] || 0), 0); const labels = samples.length === 1 ? Object.entries(samples[0].metric).filter(([key]) => !["namespace", "pod", "job", "__name__"].includes(key)).map(([key, label]) => `${key}: ${label}`).join(" · ") : samples.length ? `${samples.length} 个指标序列` : ""; return <article className="metric-card" key={name}><span>{name}</span>{samples.length ? <div className="metric-value"><b>{formatMetric(name, value)}</b><small>{labels || "实例指标"}</small></div> : <div className="metric-empty">暂时没有数据</div>}</article>; })}</div></section>)}<p className="updated-at"><Server size={14} /> 最近查询 {new Date(updatedAt).toLocaleString("zh-CN")}</p></main>;
}
