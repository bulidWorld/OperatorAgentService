"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, Clock3, Database, RefreshCw } from "lucide-react";
import TimeSeriesChart from "@/components/time-series-chart";
import type { DatabaseChartUnit } from "@/lib/prometheus/data-monitor";
import type { ChartSeries } from "@/lib/chart";

type ChartData = { id: string; title: string; description: string; unit: DatabaseChartUnit; series: ChartSeries[]; error?: string };
type TrendData = { step: number; charts: ChartData[] };
const presets = [{ label: "过去 15 分钟", seconds: 900 }, { label: "过去 1 小时", seconds: 3600 }, { label: "过去 6 小时", seconds: 21600 }, { label: "过去 7 天", seconds: 604800 }];

/** 将时间戳格式化为 datetime-local 输入框使用的本地时间。
 * @param value Unix 时间戳，单位秒。
 * @returns YYYY-MM-DDTHH:mm 格式的本地时间字符串。
 */
function localInput(value: number) {
  const date = new Date(value * 1000 + 8 * 3600000);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}T${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

/** 展示数据库趋势图并处理快捷范围、自定义范围和刷新操作。
 * @returns PostgreSQL 指标筛选器与响应式趋势图网格。
 */
export default function DataMonitor() {
  const [range, setRange] = useState(900);
  const [startText, setStartText] = useState("");
  const [endText, setEndText] = useState("");
  const [applied, setApplied] = useState({ start: 0, end: 0 });
  const [data, setData] = useState<TrendData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rangeError, setRangeError] = useState("");

  /** 从服务端加载固定指标白名单中的趋势图数据。
   * @returns 查询完成后更新页面图表或错误提示。
   */
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/operator-agent-service/api/prometheus/database-trend?start=${applied.start}&end=${applied.end}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "数据库指标查询失败");
      setData(body);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "数据库指标查询失败"); }
    finally { setLoading(false); }
  }, [applied]);
  useEffect(() => {
    const end = Math.floor(Date.now() / 1000);
    setStartText(localInput(end - 900)); setEndText(localInput(end)); setApplied({ start: end - 900, end });
  }, []);
  useEffect(() => { if (applied.end > applied.start) void load(); }, [applied, load]);

  /** 应用预设时间范围并同步自定义输入框。
   * @param seconds 需要显示的时间范围秒数。
   * @returns 更新当前查询区间。
   */
  const choosePreset = (seconds: number) => {
    const end = Math.floor(Date.now() / 1000); const start = end - seconds;
    setRange(seconds); setStartText(localInput(start)); setEndText(localInput(end)); setRangeError(""); setApplied({ start, end });
  };

  /** 校验并应用用户输入的起止时间。
   * @returns 时间范围合法时开始查询，否则显示输入错误。
   */
  const applyCustom = () => {
    const start = Math.floor(new Date(`${startText}:00+08:00`).getTime() / 1000); const end = Math.floor(new Date(`${endText}:00+08:00`).getTime() / 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) { setRangeError("结束时间必须晚于开始时间"); return; }
    if (end > Date.now() / 1000 + 60) { setRangeError("结束时间不能晚于当前时间"); return; }
    if (end - start > 7 * 86400) { setRangeError("自定义范围最多为 7 天"); return; }
    setRangeError(""); setRange(0); setApplied({ start, end });
  };

  const span = useMemo(() => applied.end <= applied.start ? "正在初始化时间范围…" : `${new Date(applied.start * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} 至 ${new Date(applied.end * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}`, [applied]);
  const groups = [{ title: "WAL 写入与刷盘", icon: Activity, ids: ["wal-write-ms", "wal-fsync-ms", "wal-write-average", "wal-fsync-average", "wal-write-count", "wal-fsync-count"] }, { title: "主库等待事件", icon: Clock3, ids: ["wait-sessions", "wait-share"] }, { title: "同步复制延迟", icon: Database, ids: ["replication-write-lag", "replication-flush-lag", "replication-replay-lag"] }];

  return <main className="data-monitor-page">
    <section className="data-monitor-hero"><div><div className="data-monitor-eyebrow"><Database size={14} /> POSTGRESQL · PG-HA</div><h1>数据库监控</h1><p>跟踪 WAL 写入与刷盘、主库等待事件和同步复制延迟</p></div><div className="data-monitor-state"><i /> Prometheus 指标</div></section>
    <section className="data-monitor-filter" aria-label="趋势时间筛选"><div className="data-monitor-filter-top"><div><b>趋势时间范围</b><small>{span}（上海时间）</small></div><button className="data-monitor-refresh" onClick={() => void load()} disabled={loading}><RefreshCw size={15} className={loading ? "data-spin" : ""} />刷新</button></div>
      <div className="data-monitor-presets">{presets.map(item => <button key={item.seconds} className={range === item.seconds ? "active" : ""} aria-pressed={range === item.seconds} onClick={() => choosePreset(item.seconds)}>{item.label}</button>)}</div>
      <div className="data-monitor-custom"><label>开始时间<input type="datetime-local" value={startText} onChange={event => setStartText(event.target.value)} /></label><span>至</span><label>结束时间<input type="datetime-local" value={endText} onChange={event => setEndText(event.target.value)} /></label><button onClick={applyCustom}>应用范围</button></div>
      {rangeError && <p className="data-monitor-range-error" role="alert">{rangeError}</p>}{error && <p className="data-monitor-error" role="alert">{error}<button onClick={() => void load()}>重试</button></p>}
    </section>
    <div className="data-monitor-note">按 15 秒抓取数据生成趋势；等待事件是采样估算值，短于抓取周期的瞬时等待可能无法观察。复制延迟可能在副本空闲时为零。</div>
    {groups.map(group => <section className="data-monitor-group" key={group.title}><div className="data-monitor-group-heading"><span><group.icon size={17} /></span><div><h2>{group.title}</h2><p>{group.ids.length} 项时间序列指标</p></div></div><div className="data-monitor-grid">{group.ids.map(id => { const chart = data?.charts.find(item => item.id === id); return <article className="data-monitor-card" key={id}>{chart ? <TimeSeriesChart title={chart.title} description={chart.description} series={chart.series} step={data?.step || 30} unit={chart.unit} start={applied.start} end={applied.end} loading={loading} /> : <div className="data-monitor-card-loading">{loading ? "正在读取指标…" : "指标暂不可用"}</div>}{chart?.error && <p className="data-monitor-chart-error">{chart.error}</p>}</article>; })}</div></section>)}
  </main>;
}
