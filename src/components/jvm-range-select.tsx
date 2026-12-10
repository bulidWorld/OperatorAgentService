"use client";

import { useRouter, useSearchParams } from "next/navigation";

/** 提供 JVM 趋势的时间范围切换。
 * @param props 当前查询的分钟数。
 * @returns 更新 URL 查询参数的时间范围选择框。
 */
export default function JvmRangeSelect({ minutes }: { minutes: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  return <label className="jvm-range-select">时间范围<select aria-label="趋势时间范围" value={minutes} onChange={(event) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("minutes", event.target.value);
    router.push(`?${params.toString()}`);
  }}><option value={15}>最近 15 分钟</option><option value={60}>最近 1 小时</option><option value={360}>最近 6 小时</option><option value={1440}>最近 24 小时</option></select></label>;
}
