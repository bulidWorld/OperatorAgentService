import { NextRequest, NextResponse } from "next/server";
import { getNodeDetail, NODE_GROUPS, type NodeGroup } from "@/lib/prometheus/node-detail";
import { getPodDetail, POD_GROUPS, type PodGroup } from "@/lib/prometheus/pod-detail";
import { isStepSelection, type StepSelection } from "@/lib/chart";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 只查询节点或 Pod 的一个图表分组。
 * @param request 查询类型、实体标识、分组和采样范围。
 * @returns 指定分组的趋势序列和时间范围；参数无效时返回 400。
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind");
  const group = params.get("group") || "";
  const minutes = Number(params.get("minutes") || 60);
  const rawStep = params.get("step") || "auto";
  const step: StepSelection = rawStep === "auto" ? "auto" : isStepSelection(Number(rawStep)) ? Number(rawStep) as StepSelection : "auto";
  if (![15, 60, 360, 1440].includes(minutes)) return NextResponse.json({ error: "无效的查询范围" }, { status: 400 });
  try {
    if (kind === "node" && Object.hasOwn(NODE_GROUPS, group)) {
      const instance = params.get("instance") || "";
      if (!instance) return NextResponse.json({ error: "缺少节点标识" }, { status: 400 });
      const selection = { minutes, step };
      const detail = await getNodeDetail(instance, minutes, step, { [group]: selection } as Partial<Record<NodeGroup, typeof selection>>, group as NodeGroup);
      return NextResponse.json({ metrics: detail.metrics, range: detail.groups[group as NodeGroup] });
    }
    if (kind === "pod" && Object.hasOwn(POD_GROUPS, group)) {
      const namespace = params.get("namespace") || "";
      const pod = params.get("pod") || "";
      if (!namespace || !pod) return NextResponse.json({ error: "缺少 Pod 标识" }, { status: 400 });
      const selection = { minutes, step };
      const detail = await getPodDetail(namespace, pod, minutes, step, { [group]: selection } as Partial<Record<PodGroup, typeof selection>>, group as PodGroup);
      return NextResponse.json({ metrics: detail.metrics, range: detail.groups[group as PodGroup] });
    }
    return NextResponse.json({ error: "无效的查询参数" }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "趋势数据查询失败" }, { status: 502 });
  }
}
