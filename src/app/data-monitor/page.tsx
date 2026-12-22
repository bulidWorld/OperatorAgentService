import DataMonitor from "@/components/data-monitor";

/** 渲染 PostgreSQL WAL、等待事件和复制延迟监控面板。
 * @returns 带快捷区间和自定义时间范围筛选的数据监控页面。
 */
export default function DataMonitorPage() {
  return <DataMonitor />;
}
