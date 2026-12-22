import { query, queryRange, type Sample } from "./http";
import { HTTP_DURATION_BUCKET_LABELS, queryStep, queryStepWithinLimit, rateWindow, type StepSelection } from "../chart";
import type { ChartSeries, Point } from "../chart";

/** JVM 指标序列响应结构。 */
export type ApplicationMetricResult = { metric: Record<string, string>; values?: [number, string][]; value?: [number, string] };

/** JVM 与 Python 应用实例列表中共用的字段。 */
export type ApplicationPod = { namespace: string; pod: string; kind: "jvm" | "python"; heapUsed: number; threads: number };

/** 合并 JVM 与 Python 运行时指标，生成带应用类型的 Pod 列表。
 * @returns 当前有 JVM 或 AutoTest Python 指标的 Pod 实例。
 */
export async function getApplicationPods(): Promise<ApplicationPod[]> {
  const [jvm, python, heap, jvmThreads, rss, pythonThreads] = await Promise.all([
    query('count by (namespace,pod) (jvm_memory_used_bytes{pod!=""})'),
    query('count by (namespace,pod) (python_info{job="auto-test-service",pod!=""})'),
    query('sum by (namespace,pod) (jvm_memory_used_bytes{area="heap"})'),
    query('sum by (namespace,pod) (jvm_threads_live_threads)'),
    query('sum by (namespace,pod) (process_resident_memory_bytes{job="auto-test-service"})'),
    query('sum by (namespace,pod) (python_threads_active{job="auto-test-service"})'),
  ]);
  const rows = new Map<string, ApplicationPod>();
  const add = (samples: Sample[], kind: ApplicationPod["kind"], memory: Sample[], threads: Sample[]) => {
    for (const sample of samples) {
      const namespace = sample.metric.namespace || "default";
      const pod = sample.metric.pod;
      if (!pod) continue;
      const find = (list: Sample[]) => Number(list.find(item => item.metric.namespace === namespace && item.metric.pod === pod)?.value?.[1] || 0);
      rows.set(`${namespace}/${pod}`, { namespace, pod, kind, heapUsed: find(memory), threads: find(threads) });
    }
  };
  add(jvm.result, "jvm", heap.result, jvmThreads.result);
  add(python.result, "python", rss.result, pythonThreads.result);
  return [...rows.values()].sort((a, b) => a.namespace.localeCompare(b.namespace) || a.pod.localeCompare(b.pod));
}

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
  const bucketQuery = `sum by (target_namespace,target_service,path,method,le) (increase(gateway_http_requests_seconds_bucket[${minutes}m]))`;
  const [requestResult, averageResult, p95Result, slowResult, rows, bucketResult] = await Promise.all([
    queryRange(requests, start, end, step), queryRange(average, start, end, step),
    queryRange(p95, start, end, step), queryRange(slow, start, end, step),
    query(`sum by (target_namespace,target_service,path,method) (increase(gateway_http_requests_seconds_count[${minutes}m]))`),
    query(bucketQuery),
  ]);
  const bucketGroups = new Map<string, Map<string, number>>();
  bucketResult.result.forEach((sample) => {
    const key = [sample.metric.target_namespace, sample.metric.target_service, sample.metric.path, sample.metric.method].join("\u0000");
    const buckets = bucketGroups.get(key) || new Map<string, number>();
    buckets.set(sample.metric.le || "", Number(sample.value?.[1] || 0));
    bucketGroups.set(key, buckets);
  });
  const routeRows = rows.result.map((sample) => {
    const key = [sample.metric.target_namespace, sample.metric.target_service, sample.metric.path, sample.metric.method].join("\u0000");
    const buckets = [...(bucketGroups.get(key) || new Map<string, number>())]
      .map(([le, cumulative]) => ({ le, upper: le === "+Inf" ? Infinity : Number(le), cumulative }))
      .filter((bucket) => Number.isFinite(bucket.upper) || bucket.le === "+Inf")
      .sort((left, right) => left.upper - right.upper);
    let previousCumulative = 0;
    let min = Number.NaN;
    let max = Number.NaN;
    const total = buckets.find((bucket) => bucket.le === "+Inf")?.cumulative || buckets.at(-1)?.cumulative || 0;
    let p99 = Number.NaN;
    let previousUpper = 0;
    for (const bucket of buckets) {
      const count = Math.max(0, bucket.cumulative - previousCumulative);
      if (count > 0) {
        if (!Number.isFinite(min)) min = previousUpper;
        if (Number.isFinite(bucket.upper)) max = bucket.upper;
      }
      if (!Number.isFinite(p99) && total > 0 && bucket.cumulative >= total * 0.99 && Number.isFinite(bucket.upper)) p99 = bucket.upper;
      previousCumulative = bucket.cumulative;
      if (Number.isFinite(bucket.upper)) previousUpper = bucket.upper;
    }
    return { ...sample, min, max, p99, requests: total };
  });
  const series = (samples: Sample[], name: (metric: Record<string, string>) => string): ChartSeries[] => samples.map(sample => ({
    name: name(sample.metric), points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter(point => Number.isFinite(point.value)),
  }));
  const sumPoints = (samples: Sample[]): Point[] => {
    const points = new Map<number, number>();
    samples.forEach(sample => (sample.values || []).forEach(([time, value]) => points.set(time, (points.get(time) || 0) + Number(value))));
    return [...points].map(([time, value]) => ({ time, value }));
  };
  return {
    rows: routeRows, step, start, end,
    requestSeries: [{ name: "全部请求", points: sumPoints(requestResult.result) }],
    averageSeries: series(averageResult.result, metric => `${metric.target_service || "未知服务"} ${metric.path || "UNKNOWN"}`),
    p95Series: series(p95Result.result, metric => `${metric.target_service || "未知服务"} ${metric.path || "UNKNOWN"}`),
    slowSeries: [{ name: "5xx / 未知状态", points: sumPoints(slowResult.result) }],
  };
}

/** 查询单条 HTTP 路由在所选时间区间内的耗时直方图。
 * @param filters 目标命名空间、服务、路径和 HTTP 方法筛选条件。
 * @param minutes 直方图统计区间长度，分钟。
 * @returns 按耗时桶拆分的请求数量；Prometheus 返回的累计桶会转换为互斥分桶。
 */
export async function getHttpRouteHistogram(filters: { target_namespace: string; target_service: string; path: string; method: string }, minutes: number) {
  const selector = Object.entries(filters).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(",");
  const result = await query(`sum by (le) (increase(gateway_http_requests_seconds_bucket{${selector}}[${minutes}m]))`);
  const buckets = result.result
    .map(sample => ({ upper: sample.metric.le, numericUpper: sample.metric.le === "+Inf" ? Infinity : Number(sample.metric.le), cumulative: Number(sample.value?.[1]) }))
    .filter(bucket => bucket.upper && Number.isFinite(bucket.cumulative) && (Number.isFinite(bucket.numericUpper) || bucket.upper === "+Inf"))
    .sort((left, right) => left.numericUpper - right.numericUpper);
  let previousUpper = 0;
  let previousCount = 0;
  return buckets.map(bucket => {
    const count = Math.max(0, Math.round(bucket.cumulative) - previousCount);
    const name = bucket.numericUpper === Infinity
      ? `> ${previousUpper} 秒`
      : previousUpper === 0
        ? `≤ ${bucket.numericUpper} 秒`
        : `(${previousUpper}, ${bucket.numericUpper}] 秒`;
    previousUpper = bucket.numericUpper;
    previousCount = Math.round(bucket.cumulative);
    return { name, count };
  });
}

/** 根据相邻 Prometheus 抓取样本的 Histogram 计数增量，查询每个 step 内最高耗时桶。
 * @param filters 目标命名空间、服务、路径和 HTTP 方法筛选条件。
 * @param minutes 整体查询区间，单位分钟。
 * @param selection 用户选择的 step；auto 会按区间长度自动计算。
 * @returns 时间采样点、该 step 内最高耗时桶及实际查询范围和 step；桶增量按抓取观测时间归入 step。
 */
export async function getHttpRouteMaxBucketByStep(
  filters: { target_namespace: string; target_service: string; path: string; method: string },
  minutes: number,
  selection: StepSelection,
) {
  const step = queryStepWithinLimit(minutes, selection);
  const end = Math.floor(Date.now() / 1000 / step) * step;
  const start = end - minutes * 60;
  const selector = Object.entries(filters).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(",");
  const result = await queryRange(`gateway_http_requests_seconds_bucket{${selector}}`, start - step, end, step);
  const bucketIncrements = new Map<number, Map<string, number>>();
  result.result.forEach(sample => {
    const le = sample.metric.le;
    if (!le) return;
    let previous: number | undefined;
    (sample.values || []).forEach(([time, raw]) => {
      const current = Number(raw);
      if (!Number.isFinite(current)) return;
      const delta = previous === undefined ? current : current >= previous ? current - previous : current;
      if (time > start && delta > 0) {
        const byBucket = bucketIncrements.get(time) || new Map<string, number>();
        byBucket.set(le, (byBucket.get(le) || 0) + delta);
        bucketIncrements.set(time, byBucket);
      }
      previous = current;
    });
  });
  const bounds = [...new Set(result.result.map(sample => sample.metric.le).filter((le): le is string => Boolean(le)))]
    .sort((left, right) => (left === "+Inf" ? Infinity : Number(left)) - (right === "+Inf" ? Infinity : Number(right)));
  const labels = bounds.map((_, index) => HTTP_DURATION_BUCKET_LABELS[index] || bounds[index]);
  const points = [...bucketIncrements.entries()].sort(([left], [right]) => left - right).flatMap(([time, increments]) => {
    let previousCumulative = 0;
    let highestIndex = -1;
    let highestCount = 0;
    bounds.forEach((le, index) => {
      const cumulative = increments.get(le) || 0;
      const count = Math.max(0, cumulative - previousCumulative);
      if (count > 0) {
        highestIndex = index;
        highestCount = count;
      }
      previousCumulative = cumulative;
    });
    return highestIndex < 0 ? [] : [{
      time,
      bucketIndex: highestIndex,
      bucketLabel: labels[highestIndex] || "未知桶",
      count: highestCount,
    }];
  });
  return { points, bucketLabels: labels.length ? labels : [...HTTP_DURATION_BUCKET_LABELS], start, end, step };
}

/** 查询单个 Pod 的 JVM 内存、GC、线程、类和 Buffer 指标。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param minutes 历史统计窗口，分钟。
 * @param endAt 可选的历史窗口终点，Unix 秒；用于查看已结束 Pod。
 * @returns JVM 指标即时样本和历史统计序列。
 */
export async function getJvmDetail(namespace: string, pod: string, minutes: number, endAt?: number) {
  const selector = `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)}`;
  const step = queryStep(minutes, "auto");
  const end = Math.floor((endAt ?? Date.now() / 1000) / step) * step;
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
  const historyDefinitions = {
    ...definitions,
    "GC 停顿次数": `increase(jvm_gc_pause_seconds_count{${selector}}[${step}s])`,
    "GC 停顿耗时": `increase(jvm_gc_pause_seconds_sum{${selector}}[${step}s])`,
  };
  const entries = await Promise.all(Object.entries(definitions).map(async ([name, expression]) => {
    try { return [name, (await query(expression, end)).result] as const; } catch { return [name, []] as const; }
  }));
  const history = await Promise.all(Object.entries(historyDefinitions).map(async ([name, expression]) => {
    try { return [name, (await queryRange(expression, start, end, step)).result] as const; } catch { return [name, []] as const; }
  }));
  return { metrics: Object.fromEntries(entries) as Record<string, Sample[]>, history: Object.fromEntries(history) as Record<string, Sample[]>, start, end, step };
}

/** 查询单个 Python Pod 的进程、事件循环、线程及垃圾回收指标。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param minutes 历史统计窗口，分钟。
 * @param endAt 可选的历史窗口终点，Unix 秒；用于查看已结束 Pod。
 * @returns Python 即时指标及对应的历史采样。
 */
export async function getPythonDetail(namespace: string, pod: string, minutes: number, endAt?: number) {
  const selector = `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)},job="auto-test-service"`;
  const step = queryStep(minutes, "auto");
  const end = Math.floor((endAt ?? Date.now() / 1000) / step) * step;
  const start = end - minutes * 60;
  const definitions: Record<string, string> = {
    "进程 RSS 内存": `process_resident_memory_bytes{${selector}}`,
    "进程虚拟内存": `process_virtual_memory_bytes{${selector}}`,
    "CPU 使用率": `rate(process_cpu_seconds_total{${selector}}[5m]) * 100`,
    "打开文件描述符": `process_open_fds{${selector}}`,
    "文件描述符上限": `process_max_fds{${selector}}`,
    "进程运行时间": `time() - process_start_time_seconds{${selector}}`,
    "活动线程": `python_threads_active{${selector}}`,
    "Asyncio 活动任务": `python_asyncio_tasks_active{${selector}}`,
    "事件循环延迟": `python_event_loop_lag_seconds{${selector}}`,
    "GC 次数": `increase(python_gc_collections_total{${selector}}[${minutes}m])`,
    "GC 回收对象": `increase(python_gc_objects_collected_total{${selector}}[${minutes}m])`,
    "GC 不可回收对象": `increase(python_gc_objects_uncollectable_total{${selector}}[${minutes}m])`,
    "GC 停顿次数": `increase(python_gc_duration_seconds_count{${selector}}[${minutes}m])`,
    "GC 停顿耗时": `increase(python_gc_duration_seconds_sum{${selector}}[${minutes}m])`,
  };
  const historyDefinitions = {
    ...definitions,
    "GC 停顿次数": `increase(python_gc_duration_seconds_count{${selector}}[${step}s])`,
    "GC 停顿耗时": `increase(python_gc_duration_seconds_sum{${selector}}[${step}s])`,
  };
  const entries = await Promise.all(Object.entries(definitions).map(async ([name, expression]) => {
    try { return [name, (await query(expression, end)).result] as const; } catch { return [name, []] as const; }
  }));
  const history = await Promise.all(Object.entries(historyDefinitions).map(async ([name, expression]) => {
    try { return [name, (await queryRange(expression, start, end, step)).result] as const; } catch { return [name, []] as const; }
  }));
  return { metrics: Object.fromEntries(entries) as Record<string, Sample[]>, history: Object.fromEntries(history) as Record<string, Sample[]>, start, end, step };
}

/** 查询 JVM 详情页某一张趋势图的数据。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param chart 趋势图标识。
 * @param minutes 查询时间范围，单位为分钟。
 * @param endAt 可选的历史窗口终点，Unix 秒。
 * @returns 指定趋势图的名称、时间序列和查询范围。
 */
export async function getJvmTrend(namespace: string, pod: string, chart: string, minutes: number, endAt?: number) {
  const selector = `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)}`;
  const step = queryStep(minutes, "auto");
  const end = Math.floor((endAt ?? Date.now() / 1000) / step) * step;
  const start = end - minutes * 60;
  const definitions: Record<string, { name: string; expression: string }[]> = {
    heap: [
      { name: "堆内存使用", expression: `jvm_memory_used_bytes{${selector},area="heap"}` },
      { name: "堆内存提交", expression: `jvm_memory_committed_bytes{${selector},area="heap"}` },
    ],
    threads: [{ name: "线程总数", expression: `jvm_threads_live_threads{${selector}}` }],
    gcCount: [{ name: "GC 停顿次数", expression: `increase(jvm_gc_pause_seconds_count{${selector}}[${step}s])` }],
    gcDuration: [{ name: "GC 停顿耗时", expression: `increase(jvm_gc_pause_seconds_sum{${selector}}[${step}s])` }],
  };
  const selected = definitions[chart];
  if (!selected) throw new Error("无效的趋势图类型");
  const series = await Promise.all(selected.map(async ({ name, expression }) => {
    const result = await queryRange(expression, start, end, step);
    const points = new Map<number, number>();
    result.result.forEach(sample => (sample.values || []).forEach(([time, value]) => {
      points.set(time, (points.get(time) || 0) + Number(value));
    }));
    return { name, points: [...points].map(([time, value]) => ({ time, value })) };
  }));
  return { series, start, end, step };
}

/** 查询 Python 详情页指定趋势图。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param chart 趋势图标识。
 * @param minutes 查询时间范围，分钟。
 * @param endAt 可选的历史窗口终点，Unix 秒。
 * @returns 指定图表的序列及查询时间范围。
 */
export async function getPythonTrend(namespace: string, pod: string, chart: string, minutes: number, endAt?: number) {
  const selector = `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)},job="auto-test-service"`;
  const step = queryStep(minutes, "auto");
  const end = Math.floor((endAt ?? Date.now() / 1000) / step) * step;
  const start = end - minutes * 60;
  const definitions: Record<string, { name: string; expression: string }[]> = {
    memory: [{ name: "进程 RSS 内存", expression: `process_resident_memory_bytes{${selector}}` }, { name: "进程虚拟内存", expression: `process_virtual_memory_bytes{${selector}}` }],
    threads: [{ name: "活动线程", expression: `python_threads_active{${selector}}` }, { name: "Asyncio 活动任务", expression: `python_asyncio_tasks_active{${selector}}` }],
    gcCount: [{ name: "GC 停顿次数", expression: `increase(python_gc_duration_seconds_count{${selector}}[${step}s])` }],
    gcDuration: [{ name: "GC 停顿耗时", expression: `increase(python_gc_duration_seconds_sum{${selector}}[${step}s])` }],
    loopLag: [{ name: "事件循环延迟", expression: `python_event_loop_lag_seconds{${selector}}` }],
  };
  const selected = definitions[chart];
  if (!selected) throw new Error("无效的趋势图类型");
  const series = await Promise.all(selected.map(async ({ name, expression }) => {
    const result = await queryRange(expression, start, end, step);
    const points = new Map<number, number>();
    result.result.forEach(sample => (sample.values || []).forEach(([time, value]) => points.set(time, (points.get(time) || 0) + Number(value))));
    return { name, points: [...points].map(([time, value]) => ({ time, value })) };
  }));
  return { series, start, end, step };
}
