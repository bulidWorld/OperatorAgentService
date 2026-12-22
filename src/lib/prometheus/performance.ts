import { query, queryRange } from "./http";

/** Prometheus 性能查询分类。 */
export type PerformanceKind = "cpu" | "disk" | "io" | "java" | "python" | "http";

/** 性能查询可选筛选条件。 */
export type PerformanceFilters = {
  namespace?: string;
  pod?: string;
  instance?: string;
  service?: string;
  path?: string;
  method?: string;
  minutes?: number;
  stepSeconds?: number;
};

/** 为 PromQL 标签构造安全的精确匹配条件。
 * @param filters 工具调用传入的性能筛选参数。
 * @param keys 参数名与 Prometheus 标签名的映射列表。
 * @returns 由 JSON 字符串转义并以逗号连接的精确标签选择器；无条件时为空字符串。
 */
function selector(filters: PerformanceFilters, keys: [keyof PerformanceFilters, string][]) {
  return keys.filter(([key]) => filters[key] !== undefined)
    .map(([key, label]) => `${label}=${JSON.stringify(filters[key])}`).join(",");
}

/** 查询一类性能指标并按指标名称组织即时样本和可选历史序列。
 * @param kind 指标类别。
 * @param filters namespace、Pod、instance、HTTP 路由及区间参数。
 * @returns 包含多个具名指标结果的格式化对象及时间范围。
 */
export async function queryPerformance(kind: PerformanceKind, filters: PerformanceFilters) {
  const gcStepSeconds = filters.stepSeconds ?? 60;
  const podSelector = selector(filters, [["namespace", "namespace"], ["pod", "pod"]]);
  const nodeSelector = selector(filters, [["instance", "instance"]]);
  const appSelector = selector(filters, [["namespace", "namespace"], ["pod", "pod"]]);
  const httpSelector = selector(filters, [["namespace", "namespace"], ["service", "target_service"], ["path", "path"], ["method", "method"]]);
  const withSelector = (metric: string, selected: string) => `${metric}{${selected}}`;
  const definitions: Record<PerformanceKind, Record<string, string>> = {
    cpu: {
      "节点 CPU 使用率（百分比）": `100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{${nodeSelector ? `${nodeSelector},` : ""}mode="idle"}[5m])))`,
      "Pod CPU 使用量（核）": `sum by (namespace,pod) (rate(container_cpu_usage_seconds_total{${podSelector ? `${podSelector},` : ""}container!="", image!=""}[5m]))`,
      "Pod CPU 限额使用率（百分比）": `100 * sum by (namespace,pod) (rate(container_cpu_usage_seconds_total{${podSelector ? `${podSelector},` : ""}container!="", image!=""}[5m])) / sum by (namespace,pod) (kube_pod_container_resource_limits{${podSelector ? `${podSelector},` : ""}resource="cpu"})`,
    },
    disk: {
      "节点文件系统使用率（百分比）": `100 * (1 - node_filesystem_avail_bytes{${nodeSelector ? `${nodeSelector},` : ""}fstype!~"tmpfs|devtmpfs|overlay|squashfs"} / node_filesystem_size_bytes{${nodeSelector ? `${nodeSelector},` : ""}fstype!~"tmpfs|devtmpfs|overlay|squashfs"})`,
      "Pod 容器可写层用量（字节）": `max by (namespace,pod,container) (container_fs_usage_bytes{${podSelector}})`,
      "节点文件系统可用容量（字节）": withSelector("node_filesystem_avail_bytes", nodeSelector),
      "节点文件系统总容量（字节）": withSelector("node_filesystem_size_bytes", nodeSelector),
    },
    io: {
      "磁盘读取吞吐（字节/秒）": `rate(node_disk_read_bytes_total{${nodeSelector ? `${nodeSelector},` : ""}device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "磁盘写入吞吐（字节/秒）": `rate(node_disk_written_bytes_total{${nodeSelector ? `${nodeSelector},` : ""}device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "磁盘读取 IOPS（次/秒）": `rate(node_disk_reads_completed_total{${nodeSelector ? `${nodeSelector},` : ""}device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "磁盘写入 IOPS（次/秒）": `rate(node_disk_writes_completed_total{${nodeSelector ? `${nodeSelector},` : ""}device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "磁盘忙碌率近似（百分比）": `100 * rate(node_disk_io_time_seconds_total{${nodeSelector ? `${nodeSelector},` : ""}device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "网络接收吞吐（字节/秒）": `rate(node_network_receive_bytes_total{${nodeSelector ? `${nodeSelector},` : ""}device!="lo"}[5m])`,
      "网络发送吞吐（字节/秒）": `rate(node_network_transmit_bytes_total{${nodeSelector ? `${nodeSelector},` : ""}device!="lo"}[5m])`,
    },
    java: {
      "堆内存使用（字节）": withSelector("jvm_memory_used_bytes", `${appSelector ? `${appSelector},` : ""}area="heap"`),
      "堆内存提交（字节）": withSelector("jvm_memory_committed_bytes", `${appSelector ? `${appSelector},` : ""}area="heap"`),
      "JVM 活动线程数": withSelector("jvm_threads_live_threads", appSelector),
      "GC 停顿次数（每 step）": `increase(${withSelector("jvm_gc_pause_seconds_count", appSelector)}[${gcStepSeconds}s])`,
      "GC 停顿耗时（秒，每 step）": `increase(${withSelector("jvm_gc_pause_seconds_sum", appSelector)}[${gcStepSeconds}s])`,
      "GC CPU 占比（0 到 1）": withSelector("jvm_gc_overhead", appSelector),
      "已加载类数量": withSelector("jvm_classes_loaded_classes", appSelector),
    },
    python: {
      "进程 RSS 内存（字节）": withSelector("process_resident_memory_bytes", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`),
      "进程虚拟内存（字节）": withSelector("process_virtual_memory_bytes", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`),
      "CPU 使用量（核）": `rate(${withSelector("process_cpu_seconds_total", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`)}[5m])`,
      "活动线程数": withSelector("python_threads_active", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`),
      "Asyncio 活动任务数": withSelector("python_asyncio_tasks_active", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`),
      "事件循环延迟（秒）": withSelector("python_event_loop_lag_seconds", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`),
      "GC 停顿次数（每 step）": `increase(${withSelector("python_gc_duration_seconds_count", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`)}[${gcStepSeconds}s])`,
      "GC 停顿耗时（秒，每 step）": `increase(${withSelector("python_gc_duration_seconds_sum", `${appSelector ? `${appSelector},` : ""}job="auto-test-service"`)}[${gcStepSeconds}s])`,
    },
    http: {
      "请求 QPS（次/秒）": `sum by (target_namespace,target_service,path,method) (rate(${withSelector("gateway_http_requests_seconds_count", httpSelector)}[5m]))`,
      "平均响应时间（毫秒）": `1000 * sum by (target_namespace,target_service,path,method) (rate(${withSelector("gateway_http_requests_seconds_sum", httpSelector)}[5m])) / sum by (target_namespace,target_service,path,method) (rate(${withSelector("gateway_http_requests_seconds_count", httpSelector)}[5m]))`,
      "P95 响应时间（秒）": `histogram_quantile(0.95, sum by (target_namespace,target_service,path,method,le) (rate(${withSelector("gateway_http_requests_seconds_bucket", httpSelector)}[5m])))`,
      "5xx / 未知状态 QPS（次/秒）": `sum by (target_namespace,target_service,path,method) (rate(${withSelector("gateway_http_requests_seconds_count", `${httpSelector ? `${httpSelector},` : ""}status=~"5..|UNKNOWN"`)}[5m]))`,
      "最近窗口请求数（次）": `sum by (target_namespace,target_service,path,method) (increase(${withSelector("gateway_http_requests_seconds_count", httpSelector)}[${filters.minutes ?? 5}m]))`,
    },
  };
  const expressions = definitions[kind];
  const metrics = await Promise.all(Object.entries(expressions).map(async ([name, promql]) => {
    const [instant, history] = await Promise.all([
      query(promql),
      filters.minutes ? queryRange(promql, Math.floor(Date.now() / 1000) - filters.minutes * 60, Math.floor(Date.now() / 1000), filters.stepSeconds ?? 60) : Promise.resolve(undefined),
    ]);
    return { name, promql, unit: name.match(/（([^）]+)）/)?.[1] ?? "依 Prometheus 原始样本", resultType: instant.resultType, result: instant.result, history: history?.result };
  }));
  return { category: kind, filters, metrics };
}
