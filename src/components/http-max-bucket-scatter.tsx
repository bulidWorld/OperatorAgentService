import { HTTP_DURATION_BUCKET_LABELS } from "@/lib/chart";
import CopyChartButton from "@/components/copy-chart-button";

/** 绘制每个 step 内最高耗时桶的时间散点图。
 * @param points 有请求的 step 采样点，包含最高桶序号及桶内请求数量。
 * @param bucketLabels 纵轴耗时桶标签。
 * @param start 整体查询范围开始时间，Unix 秒。
 * @param end 整体查询范围结束时间，Unix 秒。
 * @param step 每个采样窗口长度，秒。
 * @returns 时间为横轴、最高耗时桶为纵轴的散点图。
 */
export default function HttpMaxBucketScatter({ points, bucketLabels, start, end, step }: {
  points: { time: number; bucketIndex: number; bucketLabel: string; count: number }[];
  bucketLabels: string[];
  start: number;
  end: number;
  step: number;
}) {
  const labels = bucketLabels.length ? bucketLabels : [...HTTP_DURATION_BUCKET_LABELS];
  const chart = { left: 145, top: 26, right: 24, bottom: 76, width: 1040, height: 430 };
  const plotWidth = chart.width - chart.left - chart.right;
  const plotHeight = chart.height - chart.top - chart.bottom;
  const span = Math.max(end - start, step);
  const copyText = [`图表：Step 内最高耗时桶`, `查询范围：${new Date(start * 1000).toISOString()} 至 ${new Date(end * 1000).toISOString()}`, `采样间隔：${step} 秒`, "横坐标：采样时间（Unix 秒及上海时区）", "纵坐标：该 step 窗口内出现请求的最高耗时桶", "附加值：该 step 内请求数量", "时间（Unix 秒）\t时间（Asia/Shanghai）\t最高耗时桶序号\t最高耗时桶\t请求数量（个）", ...points.map(point => `${point.time}\t${formatTime(point.time)}\t${point.bucketIndex}\t${point.bucketLabel}\t${point.count}`)].join("\n");
  /** 将采样时间映射到 SVG 横坐标。
   * @param time Unix 秒时间戳。
   * @returns 图表内对应的横坐标。
   */
  const x = (time: number) => chart.left + (time - start) / span * plotWidth;
  /** 将耗时桶序号映射到 SVG 纵坐标，较慢的桶显示在上方。
   * @param index 从最快桶开始的零基序号。
   * @returns 图表内对应的纵坐标。
   */
  const y = (index: number) => chart.top + plotHeight - index / Math.max(labels.length - 1, 1) * plotHeight;
  /** 格式化时间轴刻度，并使用上海时区显示。
   * @param time Unix 秒时间戳。
   * @returns 区间内易读的本地时间字符串。
   */
  const formatTime = (time: number) => new Date(time * 1000).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return <div className="http-max-bucket-scatter">
    <CopyChartButton text={copyText} />
    <div className="http-max-bucket-heading">
      <div><h2>Step 内最高耗时桶</h2><p>横轴为时间 · 纵轴为该 step 窗口内出现请求的最高耗时桶 · step={step >= 60 ? `${step / 60} 分钟` : `${step} 秒`}</p></div>
    </div>
    <svg className="http-max-bucket-scatter-svg" viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" aria-label="每个 step 内最高请求耗时桶散点图">
      {labels.map((label, index) => <g key={label}>
        <line x1={chart.left} x2={chart.width - chart.right} y1={y(index)} y2={y(index)} className="http-histogram-gridline" />
        <text x={chart.left - 12} y={y(index) + 4} textAnchor="end">{label}</text>
      </g>)}
      {[0, 1, 2, 3, 4].map(index => {
        const fraction = index / 4;
        const time = start + span * fraction;
        const tickX = chart.left + plotWidth * fraction;
        return <g key={index}>
          <line x1={tickX} x2={tickX} y1={chart.top} y2={chart.height - chart.bottom} className="http-histogram-gridline http-histogram-gridline-vertical" />
          <text x={tickX} y={chart.height - chart.bottom + 22} textAnchor={index === 0 ? "start" : index === 4 ? "end" : "middle"}>{formatTime(time)}</text>
        </g>;
      })}
      {points.map(point => <g key={`${point.time}-${point.bucketIndex}`}>
        <title>{`${formatTime(point.time)} · ${point.bucketLabel} · ${point.count.toLocaleString("zh-CN")} 个请求`}</title>
        <circle cx={x(point.time)} cy={y(point.bucketIndex)} r="4.5" className="http-max-bucket-point" />
      </g>)}
      {!points.length && <text x={chart.left + plotWidth / 2} y={chart.top + plotHeight / 2} textAnchor="middle" className="http-max-bucket-empty">当前区间没有可绘制的 step 采样点</text>}
      <text x={18} y={chart.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 18 ${chart.top + plotHeight / 2})`} className="http-histogram-axis-title">Step 内最高耗时桶</text>
      <text x={chart.left + plotWidth / 2} y={chart.height - 10} textAnchor="middle" className="http-histogram-axis-title">时间（上海时区）</text>
    </svg>
    <div className="http-latency-histogram-footnote">抓取间隔为 15 秒；step 小于抓取间隔时，Prometheus 可能没有足够样本计算该窗口的桶增量。散点仅显示该 step 窗口内有请求的点。</div>
  </div>;
}
