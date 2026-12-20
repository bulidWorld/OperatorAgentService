import { NextRequest, NextResponse } from "next/server";
import { query, queryRange } from "@/lib/prometheus/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 查询磁盘监控的对象列表或指定对象的磁盘时间序列。
 * @param request 包含 kind、实体标识和 action 的 HTTP 请求。
 * @returns 节点/Pod 列表或各类磁盘指标的时间序列。
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  try {
    if (params.get("action") === "list") {
      const expression = kind === "pods" ? "container_fs_usage_bytes" : "node_filesystem_size_bytes{fstype!~\"tmpfs|devtmpfs|overlay|squashfs\"}";
      const result = await query(expression);
      const values = new Map<string, { id: string; name: string; detail: string }>();
      for (const sample of result.result) {
        const labels = sample.metric;
        if (kind === "pods" && (!labels.namespace || !labels.pod)) continue;
        const id = kind === "pods" ? `${labels.namespace}/${labels.pod}` : labels.instance || labels.node || "";
        if (!id || values.has(id)) continue;
        values.set(id, { id, name: kind === "pods" ? labels.pod : labels.node || labels.instance, detail: kind === "pods" ? labels.namespace : labels.instance || "节点" });
      }
      return NextResponse.json({ items: [...values.values()].sort((a, b) => a.id.localeCompare(b.id)) });
    }
    const now = Math.floor(Date.now() / 1000);
    const requestedStart = Number(params.get("start"));
    const requestedEnd = Number(params.get("end"));
    const end = Number.isFinite(requestedEnd) && requestedEnd > 0 ? Math.floor(requestedEnd) : now;
    const start = Number.isFinite(requestedStart) && requestedStart > 0 ? Math.floor(requestedStart) : end - 3600;
    if (start >= end || end - start > 7 * 24 * 3600) {
      return NextResponse.json({ error: "查询范围必须有效且不超过 7 天" }, { status: 400 });
    }
    // 根据时间跨度自动控制采样点数量，避免长时间范围产生过密查询。
    const step = Math.max(15, Math.min(300, Math.ceil((end - start) / 180)));
    const selector = kind === "nodes"
      ? `instance=${JSON.stringify(params.get("id") || "")}`
      : `namespace=${JSON.stringify((params.get("id") || "").split("/")[0])},pod=${JSON.stringify((params.get("id") || "").split("/").slice(1).join("/"))}`;
    const podLabels = Object.fromEntries(selector.split(",").map(part => {
      const [key, raw = ""] = part.split("=");
      try { return [key, JSON.parse(raw) as string]; } catch { return [key, raw]; }
    }));
    const claims = kind === "pods" ? await query(`kube_pod_spec_volumes_persistentvolumeclaims_info{namespace=${JSON.stringify(podLabels.namespace)},pod=${JSON.stringify(podLabels.pod)}}`).catch(() => ({ result: [] })) : { result: [] };
    const claimNames = [...new Set(claims.result.map(sample => sample.metric.persistentvolumeclaim).filter(Boolean))];
    const pvcSelector = `namespace=${JSON.stringify(podLabels.namespace)},persistentvolumeclaim=~${JSON.stringify(claimNames.join("|"))}`;
    /** 生成区分 PVC、PV 与节点的用量曲线名称。
     * @param metric Prometheus 返回的卷标签。
     * @param suffix 曲线类型，例如实际使用或声明容量。
     * @param fallback 缺少卷标签时使用的名称。
     * @returns 用于图例显示的曲线名称。
     */
    const volumeMetricLabels = (metric: Record<string, string>, suffix: string, fallback: string) => {
      const volume = [metric.persistentvolumeclaim, metric.persistentvolume, metric.node].filter(Boolean).join(" · ") || fallback;
      return `${volume} · ${suffix}`;
    };
    const queries: Record<string, string> = kind === "nodes" ? {
      "文件系统使用率": `100 * (1 - node_filesystem_avail_bytes{${selector},fstype!~"tmpfs|devtmpfs|overlay|squashfs"} / node_filesystem_size_bytes{${selector},fstype!~"tmpfs|devtmpfs|overlay|squashfs"})`,
      "读取吞吐": `rate(node_disk_read_bytes_total{${selector},device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "写入吞吐": `rate(node_disk_written_bytes_total{${selector},device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "读取 IOPS": `rate(node_disk_reads_completed_total{${selector},device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "写入 IOPS": `rate(node_disk_writes_completed_total{${selector},device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
      "设备忙碌率": `100 * rate(node_disk_io_time_seconds_total{${selector},device!~"loop.*|ram.*|fd.*|sr.*"}[5m])`,
    } : { "容器可写层用量": `max by (namespace,pod,container) (container_fs_usage_bytes{${selector}})` };
    if (kind === "pods" && claimNames.length) {
      queries["存储卷实际使用容量"] = `max by (namespace,persistentvolumeclaim,persistentvolume,node) (local_pv_used_bytes{${pvcSelector}})`;
      queries["__存储卷声明容量"] = `max by (namespace,persistentvolumeclaim,persistentvolume,node) (local_pv_capacity_bytes{${pvcSelector}})`;
    }
    const entries = await Promise.all(Object.entries(queries).map(async ([name, promql]) => ({ name, result: await queryRange(promql, start, end, step) })));
    const capacitySeries = entries.find(entry => entry.name === "__存储卷声明容量")?.result.result || [];
    const charts = entries.filter(entry => entry.name !== "__存储卷声明容量").map(({ name, result }) => {
      const series = result.result.map(sample => ({
        name: name === "存储卷实际使用容量"
          ? volumeMetricLabels(sample.metric, "实际使用", name)
          : [sample.metric.device, sample.metric.mountpoint, sample.metric.persistentvolumeclaim, sample.metric.container, sample.metric.node].filter(Boolean).join(" · ") || name,
        points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter(point => Number.isFinite(point.value)),
      }));
      if (name === "存储卷实际使用容量") {
        series.push(...capacitySeries.map(sample => ({
          name: volumeMetricLabels(sample.metric, "声明容量", name),
          points: (sample.values || []).map(([time, value]) => ({ time, value: Number(value) })).filter(point => Number.isFinite(point.value)),
        })));
      }
      return { name, series };
    });
    return NextResponse.json({ charts });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "磁盘指标查询失败" }, { status: 502 });
  }
}
