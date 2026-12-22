import CopyChartButton from "@/components/copy-chart-button";

/** 绘制所选时间区间内各请求耗时分桶的数量直方图。
 * @param buckets 按耗时上限排序的互斥桶和请求数量。
 * @param minutes 统计区间长度，分钟。
 * @returns 请求耗时直方图或无采样提示。
 */
export default function HttpLatencyHistogram({ buckets, minutes }: {
  buckets: { name: string; count: number }[];
  minutes: number;
}) {
  const maxCount = Math.max(0, ...buckets.map(bucket => bucket.count));
  const axisMax = Math.max(1, Math.ceil(maxCount));
  const chart = { left: 72, top: 28, right: 20, bottom: 72, width: 960, height: 380 };
  const plotWidth = chart.width - chart.left - chart.right;
  const plotHeight = chart.height - chart.top - chart.bottom;
  const slotWidth = buckets.length ? plotWidth / buckets.length : plotWidth;
  const barWidth = Math.min(56, slotWidth * 0.62);
  const copyText = [`图表：请求耗时直方图`, `查询范围：最近 ${minutes} 分钟`, "横坐标：请求耗时分桶", "纵坐标：该分桶内请求数量（个）", "请求耗时分桶\t请求数量（个）", ...buckets.map(bucket => `${bucket.name}\t${bucket.count}`)].join("\n");

  return <div className="http-latency-histogram">
    <CopyChartButton text={copyText} />
    <div className="http-latency-histogram-heading">
      <div><h2>请求耗时直方图</h2><p>最近 {minutes === 10080 ? "7 天" : minutes === 1440 ? "24 小时" : `${minutes / 60} 小时`} · 柱高表示该耗时分桶内的请求数量</p></div>
    </div>
    {!buckets.length ? <div className="chart-empty">所选时间区间内没有可用的请求耗时分桶数据。</div> : <svg className="http-latency-histogram-svg" viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" aria-label="请求耗时分桶数量直方图">
      {[0, 1, 2, 3, 4].map(index => {
        const value = axisMax * (1 - index / 4);
        const y = chart.top + plotHeight * index / 4;
        return <g key={index}>
          <line x1={chart.left} x2={chart.width - chart.right} y1={y} y2={y} className="http-histogram-gridline" />
          <text x={chart.left - 12} y={y + 4} textAnchor="end">{value.toLocaleString("zh-CN", { maximumFractionDigits: 1 })}</text>
        </g>;
      })}
      {buckets.map((bucket, index) => {
        const height = bucket.count / axisMax * plotHeight;
        const x = chart.left + slotWidth * index + (slotWidth - barWidth) / 2;
        const y = chart.top + plotHeight - height;
        const label = bucket.name.replace(" 秒", "s");
        return <g key={bucket.name}>
          <title>{`${bucket.name}：${bucket.count.toLocaleString("zh-CN")} 个请求`}</title>
          <rect x={x} y={y} width={barWidth} height={height} rx="4" className="http-histogram-bar" />
          <text x={x + barWidth / 2} y={Math.max(chart.top + 14, y - 7)} textAnchor="middle" className="http-histogram-value">{bucket.count.toLocaleString("zh-CN")}</text>
          <text x={chart.left + slotWidth * (index + 0.5)} y={chart.height - chart.bottom + 24} textAnchor="middle" className="http-histogram-label">{label}</text>
        </g>;
      })}
      <text x={18} y={chart.top + plotHeight / 2} textAnchor="middle" transform={`rotate(-90 18 ${chart.top + plotHeight / 2})`} className="http-histogram-axis-title">请求数量</text>
      <text x={chart.left + plotWidth / 2} y={chart.height - 10} textAnchor="middle" className="http-histogram-axis-title">请求耗时分桶</text>
    </svg>}
    {buckets.length > 0 && <div className="http-latency-histogram-footnote">耗时分桶：≤0.1 秒、0.1–0.5 秒、0.5–1 秒、1–3 秒、3–5 秒、5–10 秒、10–30 秒、30–60 秒、&gt;60 秒。数量按 Prometheus Histogram 累计桶差值计算。</div>}
  </div>;
}
