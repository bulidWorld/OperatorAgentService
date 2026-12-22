import { query, type Sample } from "./http";
import { getApplicationPods, type ApplicationPod } from "./application-metrics";

/** 单个 JVM 或 Python Pod 实例的运行状态。 */
export type ApplicationInstance = {
  namespace: string;
  pod: string;
  kind: "jvm" | "python";
  startedAt: number | null;
  endedAt: number | null;
  active: boolean;
  heapUsed: number;
  threads: number;
};

/** Deployment 及其当前、历史应用实例。 */
export type ApplicationDeployment = {
  namespace: string;
  name: string;
  instances: ApplicationInstance[];
};

const HISTORY_WINDOW = "30d";
const HISTORY_SUBQUERY_STEP = "5m";

/** 生成通过命名空间与 Pod 精确匹配的 PromQL 标签选择器。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @returns 已转义的 PromQL 标签选择器。
 */
function podSelector(namespace: string, pod: string) {
  return `namespace=${JSON.stringify(namespace)},pod=${JSON.stringify(pod)}`;
}

/** 读取 Prometheus 样本的当前数值。
 * @param sample Prometheus 即时样本。
 * @returns 有效数值；样本缺失或数值无效时返回 null。
 */
function sampleValue(sample: Sample | undefined): number | null {
  const value = Number(sample?.value?.[1]);
  return Number.isFinite(value) ? value : null;
}

/** 从 Pod 实例名兜底推导 Deployment 名称。
 * @param pod Kubernetes Pod 名称。
 * @returns 去掉 ReplicaSet 哈希与 Pod 后缀后的 Deployment 名称。
 */
function inferDeploymentName(pod: string) {
  return pod.replace(/-[a-z0-9]{9,10}-[a-z0-9]{5}$/, "");
}

/** 为命名空间和 Pod 构造稳定的关联键。
 * @param namespace Pod 命名空间。
 * @param pod Pod 名称。
 * @returns 不会与普通 Kubernetes 名称冲突的复合键。
 */
function instanceKey(namespace: string, pod: string) {
  return `${namespace}\u0000${pod}`;
}

/** 合并活动指标、30 天历史序列和 Kubernetes owner 指标，按 Deployment 分组。
 * @returns 按命名空间和名称排序的 Deployment 及其 Pod 实例列表。
 */
export async function getApplicationDeployments(): Promise<ApplicationDeployment[]> {
  const [currentPods, jvmHistory, pythonHistory, starts, podOwners, replicaSetOwners, running] = await Promise.all([
    getApplicationPods(),
    query(`max by (namespace,pod) (max_over_time((timestamp(jvm_memory_used_bytes{pod!=""}))[${HISTORY_WINDOW}:${HISTORY_SUBQUERY_STEP}]))`),
    query(`max by (namespace,pod) (max_over_time((timestamp(python_info{job="auto-test-service",pod!=""}))[${HISTORY_WINDOW}:${HISTORY_SUBQUERY_STEP}]))`),
    query(`max_over_time(kube_pod_start_time[${HISTORY_WINDOW}])`),
    query(`max_over_time(kube_pod_owner{owner_kind="ReplicaSet",owner_is_controller="true"}[${HISTORY_WINDOW}])`),
    query(`max_over_time(kube_replicaset_owner{owner_kind="Deployment",owner_is_controller="true"}[${HISTORY_WINDOW}])`),
    query('kube_pod_status_phase{phase="Running"} == 1'),
  ]);
  const byPod = new Map(currentPods.map((item) => [instanceKey(item.namespace, item.pod), item]));
  const owners = new Map<string, string>();
  const replicaSetDeployments = new Map<string, string>();
  const startTimes = new Map<string, number>();
  const activePods = new Set<string>();
  const latestMetrics = new Map<string, { timestamp: number; kind: ApplicationPod["kind"] }>();
  mergeOwnerRelationships(podOwners.result, replicaSetOwners.result, owners, replicaSetDeployments);
  for (const sample of starts.result) {
    const value = sampleValue(sample);
    if (sample.metric.namespace && sample.metric.pod && value !== null) startTimes.set(instanceKey(sample.metric.namespace, sample.metric.pod), value);
  }
  for (const sample of running.result) {
    if (sample.metric.namespace && sample.metric.pod) activePods.add(instanceKey(sample.metric.namespace, sample.metric.pod));
  }
  mergeMetricHistory(jvmHistory.result, "jvm", latestMetrics);
  mergeMetricHistory(pythonHistory.result, "python", latestMetrics);
  const deployments = new Map<string, ApplicationDeployment>();
  for (const [key, history] of latestMetrics) {
    const split = key.indexOf("\u0000");
    const namespace = key.slice(0, split);
    const pod = key.slice(split + 1);
    const ownerReplicaSet = owners.get(key);
    const name = ownerReplicaSet ? replicaSetDeployments.get(instanceKey(namespace, ownerReplicaSet)) : undefined;
    const deploymentName = name || inferDeploymentName(pod) || "未归属 Deployment";
    const deploymentKey = instanceKey(namespace, deploymentName);
    const deployment = deployments.get(deploymentKey) || { namespace, name: deploymentName, instances: [] };
    const current = byPod.get(key);
    const active = activePods.has(key);
    deployment.instances.push({ namespace, pod, kind: history.kind, startedAt: startTimes.get(key) ?? null,
      endedAt: active ? null : history.timestamp, active, heapUsed: current?.heapUsed || 0, threads: current?.threads || 0 });
    deployments.set(deploymentKey, deployment);
  }
  return [...deployments.values()]
    .map((deployment) => ({ ...deployment, instances: deployment.instances.sort((a, b) => Number(b.active) - Number(a.active) || (b.startedAt || 0) - (a.startedAt || 0)) }))
    .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name));
}

/** 合并 Pod 到 ReplicaSet 以及 ReplicaSet 到 Deployment 的历史 owner 关系。
 * @param podOwners Prometheus 保存的 Pod owner 历史样本。
 * @param replicaSetOwners Prometheus 保存的 ReplicaSet owner 历史样本。
 * @param owners 输出的 Pod 到 ReplicaSet 映射。
 * @param replicaSetDeployments 输出的 ReplicaSet 到 Deployment 映射。
 * @returns 完成两个 owner 关系映射的填充。
 */
function mergeOwnerRelationships(podOwners: Sample[], replicaSetOwners: Sample[], owners: Map<string, string>, replicaSetDeployments: Map<string, string>) {
  podOwners.forEach((sample) => {
    const { namespace, pod, owner_name: ownerName } = sample.metric;
    if (namespace && pod && ownerName) owners.set(instanceKey(namespace, pod), ownerName);
  });
  replicaSetOwners.forEach((sample) => {
    const { namespace, replicaset, owner_name: ownerName } = sample.metric;
    if (namespace && replicaset && ownerName) replicaSetDeployments.set(instanceKey(namespace, replicaset), ownerName);
  });
}

/** 合并一种应用类型的历史指标，保留每个 Pod 最后一次采集时间。
 * @param samples JVM 或 Python Pod 历史指标样本。
 * @param kind 应用运行时类型。
 * @param output 共享的 Pod 历史映射。
 * @returns 将样本中的 Pod 和最后采集时间写入映射。
 */
function mergeMetricHistory(samples: Sample[], kind: ApplicationPod["kind"], output: Map<string, { timestamp: number; kind: ApplicationPod["kind"] }>) {
  samples.forEach((sample) => {
    const { namespace, pod } = sample.metric;
    const timestamp = sampleValue(sample);
    if (!namespace || !pod || timestamp === null) return;
    const key = instanceKey(namespace, pod);
    const existing = output.get(key);
    if (!existing || timestamp > existing.timestamp) output.set(key, { timestamp, kind });
  });
}

/** 查询指定 Deployment 的当前与历史应用 Pod。
 * @param namespace Deployment 命名空间。
 * @param deployment Deployment 名称。
 * @returns 匹配的 Deployment；当前 30 天内没有应用指标时返回 null。
 */
export async function getApplicationDeployment(namespace: string, deployment: string) {
  const items = await getApplicationDeployments();
  return items.find((item) => item.namespace === namespace && item.name === deployment) || null;
}

/** 查询单个 Pod 的启动、结束和激活状态。
 * @param namespace Pod 所属命名空间。
 * @param pod Pod 名称。
 * @param kind Pod 应用运行时类型。
 * @returns Kubernetes 启动时间、Prometheus 最后采集时间及当前激活状态。
 */
export async function getApplicationPodLifecycle(namespace: string, pod: string, kind: ApplicationPod["kind"]) {
  const selector = podSelector(namespace, pod);
  const metric = kind === "python" ? `python_info{${selector},job="auto-test-service"}` : `jvm_memory_used_bytes{${selector}}`;
  const [start, active, latest] = await Promise.all([
    query(`max_over_time(kube_pod_start_time{${selector}}[${HISTORY_WINDOW}])`),
    query(`kube_pod_status_phase{${selector},phase="Running"} == 1`),
    query(`max by (namespace,pod) (max_over_time((timestamp(${metric}))[${HISTORY_WINDOW}:${HISTORY_SUBQUERY_STEP}]))`),
  ]);
  const isActive = active.result.length > 0;
  return {
    startedAt: sampleValue(start.result[0]) ?? null,
    endedAt: isActive ? null : sampleValue(latest.result[0]),
    active: isActive,
  };
}
