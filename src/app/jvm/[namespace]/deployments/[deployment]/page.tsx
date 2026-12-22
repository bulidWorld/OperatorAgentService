import { ApplicationDeploymentPage } from "@/components/application-metrics";
import { getApplicationDeployment } from "@/lib/prometheus/application-deployments";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 Deployment 的当前和历史应用 Pod。
 * @param props Deployment 的命名空间和名称路由参数。
 * @returns Deployment Pod 实例列表页面。
 */
export default async function ApplicationDeploymentDetailPage({ params }: { params: Promise<{ namespace: string; deployment: string }> }) {
  const { namespace, deployment } = await params;
  const decodedNamespace = decodeURIComponent(namespace);
  const decodedDeployment = decodeURIComponent(deployment);
  const result = await getApplicationDeployment(decodedNamespace, decodedDeployment);
  return <ApplicationDeploymentPage deployment={result} updatedAt={new Date().toISOString()} />;
}
