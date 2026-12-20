"use client";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import TimeSeriesChart from "@/components/time-series-chart";
import NodeChartControl from "@/components/node-chart-control";
import type { ChartSeries, ChartUnit } from "@/lib/chart";
import type { NodeGroup, NodeGroupDetail, NodeGroupSelection } from "@/lib/prometheus/node-detail";

type DeviceSeries = ChartSeries & { device?: string; metricKey?: string };
export type NodePanelChart = { title: string; description: string; unit: ChartUnit; rate: boolean; keys: string[]; metricNames: Record<string, string>; series: DeviceSeries[] };

/** 渲染一个 Node 指标面板，包括图表组设置和设备筛选。
 * @param group 指标分组键。
 * @param title 面板标题。
 * @param charts 面板中的图表定义和曲线数据。
 * @param range 当前组的起止时间、step 和 rate 窗口。
 * @returns Node 指标面板 React 元素。
 */
export default function NodeMetricPanel({ group, title, charts, range }: {
  group: NodeGroup; title: string; charts: NodePanelChart[]; range: NodeGroupDetail;
}) {
  const [device, setDevice] = useState("all");
  const [currentCharts, setCurrentCharts] = useState(charts);
  const [currentRange, setCurrentRange] = useState(range);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const devices = group === "disk" ? [...new Set(charts.flatMap(chart => chart.series.map(series => series.device).filter((value): value is string => !!value)))].sort() : [];
  /** 仅重新查询当前分组，并替换当前分组图表的数据。
   * @param minutes 查询时间范围，单位为分钟。
   * @param step 查询采样间隔。
   * @returns 异步更新当前面板数据。
   */
  const refresh = async (minutes: number, step: NodeGroupSelection["step"]) => {
    setLoading(true);
    setError("");
    try {
      const basePath = window.location.pathname.split("/nodes/")[0].split("/pods/")[0];
      const params = new URLSearchParams({ kind: window.location.pathname.includes("/nodes/") ? "node" : "pod", group, minutes: String(minutes), step: String(step) });
      if (params.get("kind") === "node") params.set("instance", decodeURIComponent(window.location.pathname.split("/nodes/")[1] || ""));
      else {
        const parts = window.location.pathname.split("/pods/")[1]?.split("/") || [];
        params.set("namespace", decodeURIComponent(parts[0] || ""));
        params.set("pod", decodeURIComponent(parts[1] || ""));
      }
      const response = await fetch(`${basePath}/api/prometheus/detail-trend?${params}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "趋势数据查询失败");
      const nextCharts = charts.map(chart => ({ ...chart, series: chart.keys.flatMap(key => (body.metrics[key] || []).map((sample: { metric: Record<string, string>; values?: [number, string][] }) => ({
        name: [chart.metricNames[key], sample.metric.device, sample.metric.mountpoint].filter(Boolean).join(" · "),
        device: sample.metric.device,
        metricKey: key,
        points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter((point: { time: number; value: number }) => Number.isFinite(point.value)),
      }))) }));
      setCurrentCharts(nextCharts);
      setCurrentRange(body.range);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "趋势数据查询失败");
    } finally {
      setLoading(false);
    }
  };
  return <section className="panel">
    <div className="panel-heading">
      <div className="node-panel-title"><h2>{title}</h2>{group === "disk" && <label>磁盘 <select aria-label="选择磁盘" value={device} onChange={event => setDevice(event.target.value)}>
        <option value="all">全部磁盘</option>
        {devices.map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>}</div>
      <NodeChartControl group={group} minutes={currentRange.minutes} step={currentRange.step} loading={loading} onQuery={refresh} />
    </div>
    {error && <p className="jvm-trend-error" role="alert">{error}</p>}
    <div className="node-panel-charts" aria-busy={loading}>{currentCharts.map(chart => <div className="node-chart-loading-wrap" key={chart.title}><TimeSeriesChart series={device === "all" ? chart.series : chart.series.filter(series => series.device === device)} step={currentRange.stepSeconds} windowSeconds={chart.rate ? currentRange.windowSeconds : undefined} title={chart.title} description={chart.description} unit={chart.unit} start={currentRange.start} end={currentRange.end} />{loading && <div className="jvm-trend-loading" role="status"><RefreshCw size={18} className="spin" />正在刷新{chart.title}…</div>}</div>)}</div>
  </section>;
}
