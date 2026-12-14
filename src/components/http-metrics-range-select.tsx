"use client";

import type { StepSelection } from "@/lib/chart";

/** 渲染 HTTP 指标页面的时间范围和可选 step 筛选器。
 * @param minutes 当前选择的时间范围，单位为分钟。
 * @param filters 路由详情页需要随表单保留的筛选条件。
 * @param step 当前选择的采样步长；未传入时不显示 step 控件。
 * @returns 选择后自动提交的时间范围表单。
 */
export default function HttpMetricsRangeSelect({ minutes, filters = {}, step }: { minutes: number; filters?: Record<string, string>; step?: StepSelection }) {
  return <form className="http-metrics-range" method="get">
    {Object.entries(filters).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
    <label htmlFor="http-metrics-minutes">统计时间</label>
    <select id="http-metrics-minutes" name="minutes" aria-label="HTTP 指标时间范围" value={minutes} onChange={event => event.currentTarget.form?.requestSubmit()}>
      <option value={60}>最近 1 小时</option><option value={360}>最近 6 小时</option>
      <option value={1440}>最近 24 小时</option><option value={10080}>最近 7 天</option>
    </select>
    {step !== undefined && <>
      <label htmlFor="http-metrics-step">Step</label>
      <select id="http-metrics-step" name="step" aria-label="HTTP 指标 step" value={step} onChange={event => event.currentTarget.form?.requestSubmit()}>
        <option value="auto">自动</option>
        <option value={5} disabled={minutes * 60 / 5 > 10000}>5 秒</option>
        <option value={15} disabled={minutes * 60 / 15 > 10000}>15 秒</option>
        <option value={30} disabled={minutes * 60 / 30 > 10000}>30 秒</option>
        <option value={60} disabled={minutes * 60 / 60 > 10000}>1 分钟</option>
        <option value={300} disabled={minutes * 60 / 300 > 10000}>5 分钟</option>
      </select>
    </>}
  </form>;
}
