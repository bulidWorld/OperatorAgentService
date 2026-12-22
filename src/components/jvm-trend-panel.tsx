"use client";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import TimeSeriesChart from "@/components/time-series-chart";
import type { ChartSeries, ChartUnit } from "@/lib/chart";

const RANGES = [15, 60, 360, 1440];

/** 渲染带独立时间范围和查询状态的 JVM 趋势图。
 * @param props 图表类型、实例信息、初始时间范围和图表展示配置。
 * @returns 可单独查询并刷新的 JVM 趋势面板。
 */
export default function JvmTrendPanel({ namespace, pod, kind = "jvm", chart, minutes, title, description, unit, step, start, end, fixedEnd, series }: {
  namespace: string; pod: string; kind?: "jvm" | "python"; chart: string; minutes: number; title: string; description: string;
  unit: ChartUnit; step: number; start: number; end: number; fixedEnd?: number; series: ChartSeries[];
}) {
  const [range, setRange] = useState(minutes);
  const [currentSeries, setCurrentSeries] = useState(series);
  const [currentStep, setCurrentStep] = useState(step);
  const [currentStart, setCurrentStart] = useState(start);
  const [currentEnd, setCurrentEnd] = useState(end);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /** 查询并仅替换当前趋势图的数据。
   * @returns 查询完成后更新图表，失败时保留原序列并显示错误。
   */
  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const basePath = window.location.pathname.split("/jvm/")[0];
      const params = new URLSearchParams({ namespace, pod, kind, chart, minutes: String(range) });
      if (fixedEnd !== undefined) params.set("end", String(fixedEnd));
      const response = await fetch(`${basePath}/api/prometheus/jvm-trend?${params}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "趋势数据查询失败");
      setCurrentSeries(body.result.series);
      setCurrentStep(body.result.step);
      setCurrentStart(body.result.start);
      setCurrentEnd(body.result.end);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "趋势数据查询失败");
    } finally {
      setLoading(false);
    }
  };

  return <article className="panel jvm-trend-panel">
    <div className="jvm-trend-panel-controls">
      <label>查询范围<select aria-label={`${title}查询范围`} value={range} onChange={event => setRange(Number(event.target.value))}>
        {RANGES.map(value => <option key={value} value={value}>{value < 60 ? `最近 ${value} 分钟` : value === 60 ? "最近 1 小时" : value === 360 ? "最近 6 小时" : "最近 24 小时"}</option>)}
      </select></label>
      <button type="button" onClick={refresh} disabled={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />{loading ? "查询中" : "查询"}</button>
    </div>
    <div className="jvm-trend-chart" aria-busy={loading}>
      <TimeSeriesChart series={currentSeries} step={currentStep} unit={unit} title={title} description={description} start={currentStart} end={currentEnd} />
      {loading && <div className="jvm-trend-loading" role="status"><RefreshCw size={20} className="spin" />正在刷新{title}…</div>}
    </div>
    {error && <p className="jvm-trend-error" role="alert">{error}</p>}
  </article>;
}
