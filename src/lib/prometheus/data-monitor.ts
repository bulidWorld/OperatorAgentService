import { queryRange, type Sample } from "./http";

/** 数据库监控图表的单位类型。 */
export type DatabaseChartUnit = "number" | "seconds";
/** 数据库监控图表的定义与 Prometheus 查询表达式。 */
export type DatabaseChartDefinition = { id: string; title: string; description: string; unit: DatabaseChartUnit; query: string };

const selector = 'job="database/pg-ha-metrics",namespace="database",pod=~"pg-ha-.*"';
const waiting = `cnpg_pg_stat_wait_events_waiting_sessions{${selector},wait_event=~"WALWrite|WALSync|SyncRep"}`;
const active = `cnpg_pg_stat_wait_events_active_sessions{${selector},wait_event=~"WALWrite|WALSync|SyncRep"}`;
const charts: DatabaseChartDefinition[] = [
  { id: "wal-write-ms", title: "WAL 写入耗时", description: "每 30 秒累计 WAL 写入耗时增量，单位毫秒。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_write_time{${selector}}[30s]))` },
  { id: "wal-fsync-ms", title: "WAL fsync 耗时", description: "每 30 秒累计 WAL fsync 耗时增量，单位毫秒。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_fsync_time{${selector}}[30s]))` },
  { id: "wal-write-average", title: "平均 WAL 写入耗时", description: "30 秒窗口内 WAL 写入耗时除以写入次数，单位毫秒/次。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_write_time{${selector}}[30s])) / clamp_min(sum by (pod) (increase(cnpg_pg_stat_wal_io_writes{${selector}}[30s])),1)` },
  { id: "wal-fsync-average", title: "平均 WAL fsync 耗时", description: "30 秒窗口内 fsync 耗时除以 fsync 次数，单位毫秒/次。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_fsync_time{${selector}}[30s])) / clamp_min(sum by (pod) (increase(cnpg_pg_stat_wal_io_fsyncs{${selector}}[30s])),1)` },
  { id: "wal-write-count", title: "WAL 写入次数", description: "30 秒窗口内 WAL 写入操作次数。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_writes{${selector}}[30s]))` },
  { id: "wal-fsync-count", title: "WAL fsync 次数", description: "30 秒窗口内 WAL fsync 操作次数。", unit: "number", query: `sum by (pod) (increase(cnpg_pg_stat_wal_io_fsyncs{${selector}}[30s]))` },
  { id: "wait-sessions", title: "等待事件会话数", description: "5 分钟窗口内采样到的平均等待会话数；瞬时等待可能漏采。", unit: "number", query: `avg by (pod,wait_event) (avg_over_time(${waiting}[5m]))` },
  { id: "wait-share", title: "等待事件会话占比", description: "等待会话数除以活动会话数的 5 分钟采样平均估算值。", unit: "number", query: `100 * avg by (pod,wait_event) (avg_over_time(${waiting}[5m])) / clamp_min(avg by (pod,wait_event) (avg_over_time(${active}[5m])),1)` },
  { id: "replication-write-lag", title: "副本写入延迟", description: "主库观测到各流复制连接写入 WAL 的当前延迟。", unit: "seconds", query: `cnpg_pg_stat_replication_write_lag_seconds{${selector}}` },
  { id: "replication-flush-lag", title: "副本刷盘延迟", description: "主库观测到各流复制连接刷盘 WAL 的当前延迟。", unit: "seconds", query: `cnpg_pg_stat_replication_flush_lag_seconds{${selector}}` },
  { id: "replication-replay-lag", title: "副本回放延迟", description: "主库观测到各流复制连接回放 WAL 的当前延迟。", unit: "seconds", query: `cnpg_pg_stat_replication_replay_lag_seconds{${selector}}` },
];

/** 将 Prometheus 样本转换为图表序列并保留关键标签作为名称。
 * @param samples Prometheus 区间查询结果。
 * @returns 可直接传入时间序列图的曲线列表。
 */
function toSeries(samples: Sample[]) {
  return samples.map((sample) => {
    const metric = sample.metric;
    const identity = metric.wait_event || metric.application_name || metric.client_addr || metric.pod || "主库";
    return { name: identity, points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter((point) => Number.isFinite(point.value)) };
  });
}

/** 查询 PostgreSQL 数据库监控指标的时间序列。
 * @param start 查询起点，Unix 秒。
 * @param end 查询终点，Unix 秒。
 * @returns 指标定义、每项曲线和实际采样间隔。
 */
export async function getDatabaseTrend(start: number, end: number) {
  const step = Math.max(30, Math.ceil((end - start) / 120));
  const results = await Promise.allSettled(charts.map((chart) => queryRange(chart.query, start, end, step)));
  return {
    step,
    charts: charts.map((chart, index) => ({ ...chart, series: results[index].status === "fulfilled" ? toSeries(results[index].value.result) : [], error: results[index].status === "rejected" ? "此指标暂时无法查询" : undefined })),
  };
}
