"use client";

import { useCallback, useEffect, useState } from "react";
import { HardDrive, RefreshCw, Search } from "lucide-react";
import TimeSeriesChart from "@/components/time-series-chart";
import type { ChartSeries, ChartUnit } from "@/lib/chart";

type MonitorItem = { id: string; name: string; detail: string };
type MonitorChart = { name: string; series: ChartSeries[] };
type TimePreset = "15m" | "1h" | "6h" | "24h" | "custom";

/** 将本地时间格式化为 datetime-local 控件接受的值。
 * @param date 要格式化的本地日期。
 * @returns YYYY-MM-DDTHH:mm 格式的时间字符串。
 */
function toLocalDateTime(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

/** 展示节点和 Pod 容器的磁盘容量、吞吐及 I/O 指标。
 * @returns 磁盘监控页面，包含资源列表、类型页签和指标图表。
 */
export default function DiskMonitorPage() {
  const [kind, setKind] = useState<"nodes" | "pods">("nodes");
  const [items, setItems] = useState<MonitorItem[]>([]);
  const [selected, setSelected] = useState("");
  const [charts, setCharts] = useState<MonitorChart[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [timePreset, setTimePreset] = useState<TimePreset>("1h");
  const [rangeStart, setRangeStart] = useState(() => toLocalDateTime(new Date(Date.now() - 3600_000)));
  const [rangeEnd, setRangeEnd] = useState(() => toLocalDateTime(new Date()));

  /** 获取当前应用在反向代理下的路径前缀。
   * @returns 磁盘监控路由之前的部署路径。
   */
  const getBasePath = () => window.location.pathname.split("/disk-monitor")[0];

  /** 根据当前级别加载可监控对象列表。
   * @returns 列表加载完成后的异步任务。
   */
  const loadItems = useCallback(async () => {
    setLoading(true); setError(""); setSelected(""); setCharts([]);
    try {
      const response = await fetch(`${getBasePath()}/api/disk-monitor?action=list&kind=${kind}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "磁盘对象加载失败");
      const nextItems: MonitorItem[] = body.items || [];
      setItems(nextItems);
      if (nextItems.length) setSelected(nextItems[0].id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "磁盘对象加载失败"); }
    finally { setLoading(false); }
  }, [kind]);

  /** 加载所选对象和时间范围内的磁盘指标。
   * @param id 节点或 namespace/pod 标识。
   * @returns 指标查询完成后的异步任务。
   */
  const loadCharts = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true); setError("");
    try {
      const start = Math.floor(new Date(rangeStart).getTime() / 1000);
      const end = Math.floor(new Date(rangeEnd).getTime() / 1000);
      const response = await fetch(`${getBasePath()}/api/disk-monitor?kind=${kind}&id=${encodeURIComponent(id)}&start=${start}&end=${end}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "磁盘指标查询失败");
      setCharts(body.charts || []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "磁盘指标查询失败"); setCharts([]); }
    finally { setLoading(false); }
  }, [kind, rangeEnd, rangeStart]);

  useEffect(() => { void loadItems(); }, [loadItems]);
  useEffect(() => { void loadCharts(selected); }, [loadCharts, selected]);

  const filtered = items.filter(item => `${item.name} ${item.detail} ${item.id}`.toLowerCase().includes(search.toLowerCase()));
  /** 更新快捷时间范围并触发对应指标查询。
   * @param preset 预设时间跨度。
   * @returns 无返回值。
   */
  const selectPreset = (preset: Exclude<TimePreset, "custom">) => {
    const end = new Date();
    const durations: Record<Exclude<TimePreset, "custom">, number> = { "15m": 15, "1h": 60, "6h": 360, "24h": 1440 };
    setRangeEnd(toLocalDateTime(end));
    setRangeStart(toLocalDateTime(new Date(end.getTime() - durations[preset] * 60_000)));
    setTimePreset(preset);
  };
  const unitFor = (name: string): ChartUnit => name.includes("使用率") || name.includes("忙碌率") ? "percent" : name.includes("吞吐") ? "bytes/s" : name.includes("用量") || name.includes("容量") ? "bytes" : "iops";
  return <main className="disk-monitor-page">
    <section className="disk-hero"><div className="disk-hero-icon"><HardDrive size={23} /></div><div><p>STORAGE OBSERVABILITY</p><h1>磁盘监控</h1><span>查看节点文件系统、块设备 I/O，以及容器存储卷用量</span></div><button className="disk-refresh" onClick={() => void (selected ? loadCharts(selected) : loadItems())} disabled={loading}><RefreshCw size={15} className={loading ? "spin" : ""} />刷新数据</button></section>
    <section className="disk-workspace panel">
      <div className="disk-tabs" role="tablist" aria-label="监控级别"><button role="tab" aria-selected={kind === "nodes"} className={kind === "nodes" ? "active" : ""} onClick={() => setKind("nodes")}>服务器节点<span>{kind === "nodes" ? items.length : ""}</span></button><button role="tab" aria-selected={kind === "pods"} className={kind === "pods" ? "active" : ""} onClick={() => setKind("pods")}>Pod 容器<span>{kind === "pods" ? items.length : ""}</span></button></div>
      <div className="disk-layout"><aside className="disk-resource-list"><div className="disk-list-head"><div><strong>{kind === "nodes" ? "节点列表" : "Pod 容器列表"}</strong><small>{filtered.length} 个资源</small></div><label className="disk-search"><Search size={15} /><input aria-label="搜索资源" placeholder="搜索名称或命名空间" value={search} onChange={event => setSearch(event.target.value)} /></label></div><div className="disk-list-items">{error && !selected && <div className="disk-list-error" role="alert">{error}</div>}{filtered.map(item => <button key={item.id} className={selected === item.id ? "selected" : ""} onClick={() => setSelected(item.id)}><span className="disk-item-icon"><HardDrive size={16} /></span><span><b>{item.name}</b><small>{item.detail}</small></span><i /></button>)}{!filtered.length && !error && <div className="disk-list-empty">{loading ? "正在读取资源…" : "暂无匹配资源"}</div>}</div></aside>
        <div className="disk-detail">{selected ? <><div className="disk-detail-head"><div><span className="disk-eyebrow">{kind === "nodes" ? "NODE STORAGE" : "CONTAINER STORAGE"}</span><h2>{items.find(item => item.id === selected)?.name || selected}</h2><p>{kind === "nodes" ? "文件系统容量与设备读写性能" : `命名空间 ${selected.split("/")[0]} · 独立展示可写层和存储卷`}</p></div></div><div className="disk-time-controls"><div className="disk-time-presets" aria-label="快捷查询范围">{([["15m", "最近 15m"], ["1h", "最近 1h"], ["6h", "最近 6h"], ["24h", "最近 24h"]] as const).map(([value, label]) => <button key={value} type="button" className={timePreset === value ? "active" : ""} aria-pressed={timePreset === value} onClick={() => selectPreset(value)}>{label}</button>)}</div><label>起始时间<input aria-label="起始时间" type="datetime-local" value={rangeStart} onChange={event => { setRangeStart(event.target.value); setTimePreset("custom"); }} /></label><label>结束时间<input aria-label="结束时间" type="datetime-local" value={rangeEnd} onChange={event => { setRangeEnd(event.target.value); setTimePreset("custom"); }} /></label><button type="button" className="disk-query-button" onClick={() => void loadCharts(selected)} disabled={loading}>查询</button></div>{error && <div className="disk-error" role="alert">{error}</div>}{kind === "pods" && <div className="disk-volume-note"><HardDrive size={17} /><span><b>存储卷趋势</b><small>按 PVC 分别展示实际使用容量；仅显示已采集到本地 PV 用量的卷</small></span></div>}<div className={`disk-chart-grid ${kind === "pods" ? "disk-chart-grid-pods" : ""}`}>{charts.map(chart => <div className="disk-chart-card" key={chart.name}><TimeSeriesChart title={chart.name} series={chart.series} step={Math.max(15, Math.min(300, Math.ceil((new Date(rangeEnd).getTime() - new Date(rangeStart).getTime()) / 1000 / 180)))} unit={unitFor(chart.name)} description={kind === "pods" && chart.name === "容器可写层用量" ? "Prometheus container_fs_usage_bytes 报告可写层已用量；并非可写层容量上限" : undefined} /></div>)}</div>{!charts.length && !loading && !error && <div className="disk-no-data">当前对象没有可展示的磁盘指标</div>}</> : <div className="disk-no-selection"><HardDrive size={32} /><b>选择一个{kind === "nodes" ? "服务器节点" : "Pod 容器"}</b><span>选择左侧资源查看磁盘使用率与性能趋势</span></div>}</div></div>
    </section>
  </main>;
}
