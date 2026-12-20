"use client";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { MANUAL_STEPS, type StepSelection } from "@/lib/chart";

/** 渲染图表分组的查询范围和 step 控件。
 * @param props 分组名称、选中值、加载状态和查询回调。
 * @returns 可单独提交该图表分组查询的控件。
 */
export default function NodeChartControl({ group, minutes, step, loading, onQuery }: {
  group: string; minutes: number; step: StepSelection; loading: boolean;
  onQuery: (minutes: number, step: StepSelection) => void;
}) {
  const [draftMinutes, setDraftMinutes] = useState(minutes);
  const [draftStep, setDraftStep] = useState<StepSelection>(step);
  return <div className="node-chart-controls">
    <label>时间范围 <select aria-label={`${group}时间范围`} value={draftMinutes} onChange={event => setDraftMinutes(Number(event.target.value))}>
      <option value={15}>15 分钟</option><option value={60}>1 小时</option><option value={360}>6 小时</option><option value={1440}>24 小时</option>
    </select></label>
    <label>step 粒度 <select aria-label={`${group} step 粒度`} value={draftStep} onChange={event => setDraftStep(event.target.value === "auto" ? "auto" : Number(event.target.value) as StepSelection)}>
      <option value="auto">自动</option>{MANUAL_STEPS.map(value => <option key={value} value={value}>{value} 秒</option>)}
    </select></label>
    <button type="button" onClick={() => onQuery(draftMinutes, draftStep)} disabled={loading}><RefreshCw size={14} className={loading ? "spin" : ""} />{loading ? "查询中" : "查询"}</button>
  </div>;
}
