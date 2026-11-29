import { readFile } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { beginHttpLog } from "./logger";

const SERVICE_ACCOUNT_DIR = "/var/run/secrets/kubernetes.io/serviceaccount";

type PodList = {
  items?: Array<{
    metadata?: { name?: string; namespace?: string };
    status?: { phase?: string };
    spec?: { containers?: Array<{ name?: string }> };
  }>;
};

/**
 * 查询集群全部 Pod，可选按容器名称子串过滤。
 * @param input.containerName 可选的容器名称搜索关键字。
 * @returns Pod 总数及其命名空间、名称、状态和容器列表。
 * @throws ServiceAccount 凭证不可用、API 请求失败或响应 JSON 无效时抛出错误。
 */
export async function getPods(input: { containerName?: string }) {
  const host = process.env.KUBERNETES_SERVICE_HOST;
  if (!host) throw new Error("未检测到集群内 Kubernetes API Server 地址");
  const hostname =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  const port =
    process.env.KUBERNETES_SERVICE_PORT_HTTPS ||
    process.env.KUBERNETES_SERVICE_PORT ||
    "443";
  const [token, ca] = await Promise.all([
    readFile(`${SERVICE_ACCOUNT_DIR}/token`, "utf8"),
    readFile(`${SERVICE_ACCOUNT_DIR}/ca.crt`),
  ]);
  const path = "/api/v1/pods";
  const finishLog = beginHttpLog({
    method: "GET",
    path,
    operation: "Kubernetes Pod 列表查询",
  });
  const result = await new Promise<PodList>((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname,
        port: Number(port),
        path,
        method: "GET",
        ca,
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          Accept: "application/json",
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const status = response.statusCode ?? 500;
          const body = Buffer.concat(chunks).toString("utf8");
          if (status < 200 || status >= 300) {
            const error = new Error(
              `Kubernetes Pod 列表 API 返回 HTTP ${status}: ${body.slice(0, 500)}`,
            );
            finishLog(status, error);
            return reject(error);
          }
          try {
            finishLog(status);
            resolve(JSON.parse(body) as PodList);
          } catch {
            const error = new Error("Kubernetes API 返回了无效 JSON");
            finishLog(status, error);
            reject(error);
          }
        });
        response.on("error", (error) => {
          finishLog(response.statusCode, error);
          reject(error);
        });
      },
    );
    req.setTimeout(20000, () =>
      req.destroy(new Error("Kubernetes API 请求超时")),
    );
    req.on("error", (error) => {
      finishLog(undefined, error);
      reject(error);
    });
    req.end();
  });

  const needle = input.containerName?.trim().toLocaleLowerCase();
  const pods = (result.items ?? []).flatMap((item) => {
    const containers = (item.spec?.containers ?? []).map(
      (container) => container.name ?? "",
    );
    if (
      needle &&
      !containers.some((name) => name.toLocaleLowerCase().includes(needle))
    )
      return [];
    if (!item.metadata?.name || !item.metadata.namespace) return [];
    return [
      {
        namespace: item.metadata.namespace,
        name: item.metadata.name,
        phase: item.status?.phase ?? "Unknown",
        containers,
      },
    ];
  });
  return { total: pods.length, pods };
}

type PodDetails = Record<string, unknown> & {
  metadata: { name: string; namespace: string };
};

/**
 * 按 Pod 名称跨命名空间查询完整 Kubernetes API 对象。
 * @param input.pod Pod 名称。
 * @returns Kubernetes API 返回的 Pod 对象。
 * @throws 参数格式无效、Pod 不存在或同名、API 请求失败或响应 JSON 无效时抛出错误。
 */
export async function getPodDetails(input: { pod: string }) {
  const { pod } = input;
  if (!/^[a-zA-Z0-9_.-]+$/.test(pod))
    throw Object.assign(new Error("pod 参数格式无效"), {
      code: "INVALID_PARAMS",
    });
  const host = process.env.KUBERNETES_SERVICE_HOST;
  if (!host) throw new Error("未检测到集群内 Kubernetes API Server 地址");
  const hostname =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  const port =
    process.env.KUBERNETES_SERVICE_PORT_HTTPS ||
    process.env.KUBERNETES_SERVICE_PORT ||
    "443";
  const [token, ca] = await Promise.all([
    readFile(`${SERVICE_ACCOUNT_DIR}/token`, "utf8"),
    readFile(`${SERVICE_ACCOUNT_DIR}/ca.crt`),
  ]);
  const query = new URLSearchParams({ fieldSelector: `metadata.name=${pod}` });
  const path = `/api/v1/pods?${query}`;
  const finishLog = beginHttpLog({
    method: "GET",
    path,
    operation: "Kubernetes Pod 详情查询",
    pod,
  });
  const items = await new Promise<PodDetails[]>((resolve, reject) => {
    const req = httpsRequest(
      {
        hostname,
        port: Number(port),
        path,
        method: "GET",
        ca,
        headers: {
          Authorization: `Bearer ${token.trim()}`,
          Accept: "application/json",
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const status = response.statusCode ?? 500;
          const body = Buffer.concat(chunks).toString("utf8");
          if (status < 200 || status >= 300) {
            let message = `Kubernetes Pod 详情 API 返回 HTTP ${status}`;
            try {
              const apiError = JSON.parse(body) as { message?: unknown };
              if (typeof apiError.message === "string")
                message = apiError.message;
            } catch {
              /* 解析失败时保留 HTTP 状态错误。 */
            }
            const error = Object.assign(new Error(message), {
              code: "UPSTREAM_ERROR",
            });
            finishLog(status, error);
            return reject(error);
          }
          try {
            const result = JSON.parse(body) as { items?: PodDetails[] };
            if (!Array.isArray(result?.items) || result.items.some(
              (item) => item?.metadata?.name !== pod ||
                typeof item.metadata.namespace !== "string" || !item.metadata.namespace,
            )) throw new Error();
            finishLog(status);
            resolve(result.items);
          } catch {
            const error = new Error("Kubernetes API 返回了无效 JSON");
            finishLog(status, error);
            reject(error);
          }
        });
        response.on("error", (error) => {
          finishLog(response.statusCode, error);
          reject(error);
        });
      },
    );
    req.setTimeout(20000, () =>
      req.destroy(new Error("Kubernetes API 请求超时")),
    );
    req.on("error", (error) => {
      finishLog(undefined, error);
      reject(error);
    });
    req.end();
  });

  // Pod 名称只在命名空间内唯一，多个匹配时避免选错资源。
  if (items.length > 1) {
    const namespaces = items.map((item) => item.metadata.namespace).sort().join("、");
    throw Object.assign(new Error(`Pod "${pod}" 在多个命名空间中存在：${namespaces}`), {
      code: "INVALID_PARAMS",
    });
  }
  const [match] = items;
  if (!match) {
    throw Object.assign(new Error(`所有命名空间中均未找到 Pod "${pod}"`), {
      code: "POD_NOT_FOUND",
    });
  }
  // 列表项可能省略类型元数据，补齐详情响应原有的顶层字段。
  return { apiVersion: "v1", kind: "Pod", ...match };
}
