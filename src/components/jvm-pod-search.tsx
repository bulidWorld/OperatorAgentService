"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";

/** 显示可筛选的 JVM Pod 行列表。
 * @param props Pod 列表及每行渲染函数。
 * @returns 搜索输入框和匹配的 Pod 行。
 */
export function JvmPodSearch({ children }: { children: React.ReactNode }) {
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    const entries = Array.isArray(children) ? children : [children];
    const normalized = query.toLowerCase();
    return entries.filter((entry) => {
      if (!normalized || !entry || typeof entry !== "object" || !("props" in entry)) return true;
      return String((entry.props as { "data-jvm-pod"?: string })["data-jvm-pod"] || "").includes(normalized);
    });
  }, [children, query]);
  return <div className="jvm-pod-list-body">
    <label className="jvm-search"><Search size={16} /><input aria-label="搜索 Pod 或命名空间" placeholder="搜索 Pod 或命名空间" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="jvm-table-head"><span>Pod 实例 / 应用类型</span><span>内存使用</span><span>活跃线程</span><span>命名空间</span><span></span></div>
    <div className="jvm-rows">{rows}</div>
  </div>;
}
