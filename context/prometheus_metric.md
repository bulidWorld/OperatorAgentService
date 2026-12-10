# Service Gateway Prometheus 指标

Prometheus endpoint 只允许输出两类指标：网关代理 HTTP 耗时 Histogram，以及 JVM 指标。其他 Spring、Micrometer、数据库、线程池、进程、系统和网关内部 Gauge/Counter 均由 Micrometer 白名单过滤，不会进入 `/actuator/prometheus`。

## HTTP 请求耗时

网关代理每完成一次请求，记录一个 `gateway.http.requests` Timer。Prometheus 导出名如下：

| 指标 | 类型 | 含义 |
|---|---|---|
| `gateway_http_requests_seconds_count` | Counter | 累计完成的代理请求数。 |
| `gateway_http_requests_seconds_sum` | Counter | 累计代理请求耗时，单位秒。 |
| `gateway_http_requests_seconds_bucket` | Histogram bucket | 各耗时上限内的累计请求数，包含 `le` 标签和 `+Inf` 桶。 |
| `gateway_http_requests_seconds_max` | Gauge | Micrometer 时间窗口内观察到的最大代理耗时，单位秒。 |

标签：

| 标签 | 含义 |
|---|---|
| `target_namespace` | 目标服务的 Kubernetes namespace。 |
| `target_service` | 目标服务名称。 |
| `path` | 匹配到的路由模板；未匹配时使用 `UNKNOWN`。 |
| `method` | HTTP 方法。 |
| `status` | HTTP 响应状态码；缺失时使用 `UNKNOWN`。 |
| `le` | Histogram 桶上限，单位秒。 |

耗时桶为 `0.1`、`0.5`、`1`、`3`、`5`、`10`、`30`、`60` 秒和 `+Inf`。指标只统计网关代理请求，不统计健康检查和对 `/actuator/prometheus` 的抓取请求。只有代理请求发生后，Prometheus 才会看到相应序列。

## JVM 指标

下列 JVM 指标由 Micrometer JVM binders 提供；具体内存池和 GC 标签随 JVM 实现变化。

| 指标 | 含义 |
|---|---|
| `jvm_info` | JVM 版本、供应商和运行时信息。 |
| `jvm_buffer_count_buffers` | 各 Buffer 池的 Buffer 数量。 |
| `jvm_buffer_memory_used_bytes` | 各 Buffer 池使用的内存字节数。 |
| `jvm_buffer_total_capacity_bytes` | 各 Buffer 池总容量字节数。 |
| `jvm_classes_loaded_classes` | 当前已加载类数量。 |
| `jvm_classes_unloaded_classes_total` | JVM 启动以来卸载类累计数量。 |
| `jvm_compilation_time_ms_total` | JIT 编译累计耗时，单位毫秒。 |
| `jvm_gc_concurrent_phase_time_seconds` | 并发 GC 阶段耗时观测。 |
| `jvm_gc_live_data_size_bytes` | 最近一次 GC 后长期存活堆数据大小。 |
| `jvm_gc_max_data_size_bytes` | 长期存活堆区域最大大小。 |
| `jvm_gc_memory_allocated_bytes_total` | JVM 启动以来累计分配的年轻代内存。 |
| `jvm_gc_memory_promoted_bytes_total` | JVM 启动以来累计晋升到老年代的内存。 |
| `jvm_gc_overhead` | GC 占用 CPU 时间比例估算，范围为 0 到 1。 |
| `jvm_gc_pause_seconds` | GC 停顿耗时观测，包含 `_count`、`_sum` 和 `_max`。 |
| `jvm_memory_committed_bytes` | JVM 已申请并可用的内存字节数。 |
| `jvm_memory_max_bytes` | 内存池可用上限字节数；`-1` 表示没有固定上限。 |
| `jvm_memory_usage_after_gc` | 最近一次 GC 后长期存活堆使用比例。 |
| `jvm_memory_used_bytes` | JVM 当前已用内存字节数。 |
| `jvm_threads_daemon_threads` | 当前存活的守护线程数。 |
| `jvm_threads_live_threads` | 当前存活线程总数。 |
| `jvm_threads_peak_threads` | JVM 启动以来线程数峰值。 |
| `jvm_threads_started_threads_total` | JVM 启动以来创建线程累计数。 |
| `jvm_threads_states_threads` | 各状态的当前线程数。 |

## 查询单个 Pod

先获取目标 Pod 名称：

```bash
kubectl -n gateway get pods -l app=service-gateway
```

Prometheus 抓取标签中包含 Kubernetes namespace 和 pod 时，用精确 Pod 名查询：

```promql
# 当前 Pod 的 JVM 堆内存
jvm_memory_used_bytes{namespace="gateway", pod="<pod-name>", area="heap"}

# 当前 Pod 的线程数
jvm_threads_live_threads{namespace="gateway", pod="<pod-name>"}

# 当前 Pod 各目标服务的代理请求 QPS
sum by (target_namespace, target_service, path, method) (
  rate(gateway_http_requests_seconds_count{namespace="gateway", pod="<pod-name>"}[5m])
)

# 当前 Pod 最近 5 分钟各接口 P95 响应时间，单位秒
histogram_quantile(
  0.95,
  sum by (target_namespace, target_service, path, method, le) (
    rate(gateway_http_requests_seconds_bucket{namespace="gateway", pod="<pod-name>"}[5m])
  )
)
```

如果 Prometheus 使用的 Kubernetes 标签名不同，请在 **Status → Targets** 中查看实际标签并调整筛选条件。每次 Pod 重建后名称会变化。

## HTTP 查询示例

```promql
# 最近 5 分钟各接口请求数
sum by (target_namespace, target_service, path, method) (
  increase(gateway_http_requests_seconds_count[5m])
)

# 最近 5 分钟各接口超过 3 秒的请求数
sum by (target_namespace, target_service, path, method) (
  increase(gateway_http_requests_seconds_count[5m])
) -
sum by (target_namespace, target_service, path, method) (
  increase(gateway_http_requests_seconds_bucket{le="3.0"}[5m])
)

# 最近 5 分钟平均耗时，单位毫秒
1000 *
sum by (target_namespace, target_service, path, method) (
  rate(gateway_http_requests_seconds_sum[5m])
) /
sum by (target_namespace, target_service, path, method) (
  rate(gateway_http_requests_seconds_count[5m])
)
```

Prometheus 抓取仍使用 `deploy/0080-servicemonitor.yaml` 中的 15 秒间隔。Counter 查询使用 `rate` 或 `increase`；Histogram 分位数用 `_bucket` 配合 `histogram_quantile` 计算。HTTP 路径必须使用路由模板，避免把业务 ID、查询参数等高基数内容放入标签。
