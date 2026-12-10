import { query, queryRange, type Sample } from "./http";
import { queryStep, rateWindow } from "../chart";
import type { ChartSeries, Point } from "../chart";

/** JVM 指标序列响应结构。 */
export type ApplicationMetricResult = { metric: Record<string, string>; values?: [number, string][]; value?: [number, string] };

/** 执行 Prometheus 查询以列出具有 JVM 指标的 Pod。
 * @returns JVM 指标中出现的 namespace 与 pod 标签组合。
 */
export async function getJvmPods() {
  const [result, heap, threads] = await Promise.all([
    query('count by (namespace, pod) (jvm_memory_used_bytes)'),
    query('sum by (namespace, pod) (jvm_memory_used_bytes{area="heap"})'),
    query('jvm_threads_live_threads'),
  ]);
  return result.result.filter((item) => item.metric.pod).map((item) => {
    const namespace = item.metric.namespace || "default";
    const pod = item.metric.pod!;
    const findValue = (samples: Sample[]) => samples.find((sample) => sample.metric.namespace === namespace && sample.metric.pod === pod)?.value?.[1];
    return { namespace, pod, heapUsed: Number(findValue(heap.result) || 0), threads: Number(findValue(threads.result) || 0) };
  });
}

/** 查询 HTTP 请求耗时 Histogram 的分位数和吞吐统计。
 * @param minutes 统计窗口长度，分钟。
 * @returns 按目标服务、路由和方法聚合的 HTTP 统计序列。
 */
export async function getHttpMetrics(minutes: number) {
  const step = queryStep(minutes, "auto");
  const window = `${rateWindow(step)}s`;
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const start = end - minutes * 60;
  const requests = `sum by (target_namespace,target_service,path,method) (rate(gateway_http_requests_seconds_count[${window}]))`;
  const average = `1000 * sum by (target_namespace,target_service,path,method) (rate(gateway_http_requests_seconds_sum[${window}])) / sum by (target_namespace,target_service,path,method) (rate(gateway_http_requests_seconds_count[${window}]))`;
  const p95 = `histogram_quantile(0.95, sum by (target_namespace,target_service,path,method,le) (rate(gateway_http_requests_seconds_bucket[${window}])))`;
  const slow = `sum by (target_namespace,target_service,path,method) (rate(gateway_http_requests_seconds_count{status=~"5..|UNKNOWN"}[${window}]))`;
  const [requestResult, averageResult, p95Result, slowResult, rows] = await Promise.all([
    queryRange(requests, start, end, step), queryRange(average, start, end, step),
    queryRange(p95, start, end, step), queryRange(slow, start, end, step),
    query(`sum by (target_namespace,target_service,path,method) (increase(gateway_http_requests_seconds_count[${minutes}m]))`),
  ]);
  const series = (samples: Sample[], name: (metric: Record<string, string>) => string): ChartSeries[] => samples.map(sample => ({
    name: name(sample.metric), points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter(point => Number.isFinite(point.value)),
  }));
  const sumPoints = (samples: Sample[]): Point[] => {
    const points = new Map<number, number>();
    samples.forEach(sample => (sample.values || []).forEach(([time, value]) => points.set(time, (points.get(time) || 0) + Number(value))));
    return [...points].map(([time, value]) => ({ time, value }));
  };
  return {
    rows: rows.result, step, start, end,
    requestSeries: [{ name: "全部请求", points: sumPoints(requestResult.result) }],
    averageSeries: series(averageResult.result, metric => `${metric.target_service || "未知服务"} ${metric.path || "UNKNOWN"}`),
    p95Series: series(p95Result.result, metric => `${metric.target_service || "未知服务"} ${metric.path || "UNKNOWN"}`),
    slowSeries: [{ name: "5xx / 未知状态", points: sumPoints(slowResult.result) }],
  };
}

/** 查询单条 HTTP 路由的正常请求与 5xx 响应耗时趋势和统计信息。
 * @param filters 目标命名空间、服务、路径和 HTTP 方法筛选条件。
 * @param minutes 历史统计窗口长度，分钟。
 * @returns 正常请求与 5xx 请求的平均耗时、P95 和请求数统计及趋势图序列。
 */
export async function getHttpRouteDetail(filters: { target_namespace: string; target_service: string; path: string; method: string }, minutes: number) {
  const step = queryStep(minutes, "auto");
  const window = `${rateWindow(step)}s`;
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const start = end - minutes * 60;
  const selector = Object.entries(filters).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(",");
  const normalSelector = `${selector},status=~"2.."`;
  const errorSelector = `${selector},status=~"5.."`;
  const requestCount = (labels: string) => `sum(increase(gateway_http_requests_seconds_count{${labels}}[${minutes}m]))`;
  const average = (labels: string) => `sum(rate(gateway_http_requests_seconds_sum{${labels}}[${window}])) / sum(rate(gateway_http_requests_seconds_count{${labels}}[${window}]))`;
  const latency = (labels: string) => `histogram_quantile(0.95, sum by (le) (rate(gateway_http_requests_seconds_bucket{${labels}}[${window}])))`;
  const expressions = await Promise.all([
    queryRange(latency(normalSelector), start, end, step), queryRange(latency(errorSelector), start, end, step),
    query(requestCount(selector)), query(requestCount(normalSelector)), query(requestCount(errorSelector)),
    query(average(normalSelector)), query(average(errorSelector)),
  ]);
  const toSeries = (samples: Sample[], label: (sample: Sample, index: number) => string): ChartSeries[] => samples.map((sample, index) => ({
    name: label(sample, index),
    points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter(point => Number.isFinite(point.value)),
  }));
  const scalar = (samples: Sample[]) => Number(samples[0]?.value?.[1] || 0);
  return {
    step, start, end,
    normalSeries: toSeries(expressions[0].result, () => "正常请求 P95"),
    errorSeries: toSeries(expressions[1].result, () => "5xx 请求 P95"),
    stats: {
      totalRequests: scalar(expressions[2].result), normalRequests: scalar(expressions[3].result), errorRequests: scalar(expressions[4].result),
      normalAverage: scalar(expressions[5].result), errorAverage: scalar(expressions[6].result),
      normalP95: scalar(expressions[0].result.map(sample => ({ ...sample, value: sample.values?.at(-1) }))),
      errorP95: scalar(expressions[1].result.map(sample => ({ ...sample, value: sample.values?.at(-1) }))),
    },
  };
}

/** 查询单个 Pod 的 JVM 内存、GC、线程、类和 Buffer 指标。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param minutes 历史统计窗口，分钟。
 * @returns JVM 指标即时样本和历史统计序列。
 */
export async function getJvmDetail(namespace: string, pod: string, minutes: number) {
  const selector = `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)}`;
  const step = queryStep(minutes, "auto");
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const start = end - minutes * 60;
  const definitions: Record<string, string> = {
    "堆内存使用": `jvm_memory_used_bytes{${selector},area="heap"}`,
    "堆内存提交": `jvm_memory_committed_bytes{${selector},area="heap"}`,
    "线程总数": `jvm_threads_live_threads{${selector}}`,
    "守护线程": `jvm_threads_daemon_threads{${selector}}`,
    "峰值线程": `jvm_threads_peak_threads{${selector}}`,
    "线程状态": `jvm_threads_states_threads{${selector}}`,
    "类加载数": `jvm_classes_loaded_classes{${selector}}`,
    "累计类卸载": `jvm_classes_unloaded_classes_total{${selector}}`,
    "Buffer 数量": `jvm_buffer_count_buffers{${selector}}`,
    "Buffer 总容量": `jvm_buffer_total_capacity_bytes{${selector}}`,
    "GC 停顿次数": `increase(jvm_gc_pause_seconds_count{${selector}}[${minutes}m])`,
    "GC 停顿耗时": `increase(jvm_gc_pause_seconds_sum{${selector}}[${minutes}m])`,
    "GC 停顿最大值": `jvm_gc_pause_seconds_max{${selector}}`,
    "累计内存分配": `increase(jvm_gc_memory_allocated_bytes_total{${selector}}[${minutes}m])`,
    "累计晋升内存": `increase(jvm_gc_memory_promoted_bytes_total{${selector}}[${minutes}m])`,
    "GC 并发阶段耗时": `jvm_gc_concurrent_phase_time_seconds{${selector}}`,
    "GC 长期存活数据": `jvm_gc_live_data_size_bytes{${selector}}`,
    "GC 老年代最大值": `jvm_gc_max_data_size_bytes{${selector}}`,
    "GC CPU 占比": `jvm_gc_overhead{${selector}}`,
    "GC 后内存使用率": `jvm_memory_usage_after_gc{${selector}}`,
    "JIT 编译耗时": `jvm_compilation_time_ms_total{${selector}}`,
    "Buffer 使用": `jvm_buffer_memory_used_bytes{${selector}}`,
  };
  const entries = await Promise.all(Object.entries(definitions).map(async ([name, expression]) => {
    try { return [name, (await query(expression)).result] as const; } catch { return [name, []] as const; }
  }));
  const history = await Promise.all(Object.entries(definitions).map(async ([name, expression]) => {
    try { return [name, (await queryRange(expression, start, end, step)).result] as const; } catch { return [name, []] as const; }
  }));
  return { metrics: Object.fromEntries(entries) as Record<string, Sample[]>, history: Object.fromEntries(history) as Record<string, Sample[]>, start, end, step };
}
