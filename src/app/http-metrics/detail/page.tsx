import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import HttpLatencyHistogram from "@/components/http-latency-histogram";
import HttpMaxBucketScatter from "@/components/http-max-bucket-scatter";
import {
  getHttpRouteHistogram,
  getHttpRouteMaxBucketByStep,
} from "@/lib/prometheus/application-metrics";
import HttpMetricsRangeSelect from "@/components/http-metrics-range-select";
import {
  isStepSelection,
  queryStepWithinLimit,
  type StepSelection,
} from "@/lib/chart";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 服务端加载 HTTP 路由请求耗时直方图。
 * @param props URL 查询参数。
 * @returns 指定路由及时间区间的请求耗时直方图页面。
 */
export default async function HttpMetricRoutePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const search = await searchParams;
  const filters = {
    target_namespace:
      typeof search.target_namespace === "string"
        ? search.target_namespace
        : "",
    target_service:
      typeof search.target_service === "string" ? search.target_service : "",
    path: typeof search.path === "string" ? search.path : "UNKNOWN",
    method: typeof search.method === "string" ? search.method : "",
  };
  const minutesValue = Number(search.minutes || 60);
  const minutes = [60, 360, 1440, 10080].includes(minutesValue)
    ? minutesValue
    : 60;
  const stepValue = typeof search.step === "string" ? search.step : "auto";
  const requestedStep = Number(stepValue);
  const requestedSelection: StepSelection =
    stepValue === "auto"
      ? "auto"
      : isStepSelection(requestedStep)
        ? requestedStep
        : "auto";
  const stepSelection: StepSelection =
    requestedSelection !== "auto" &&
    queryStepWithinLimit(minutes, requestedSelection) !== requestedSelection
      ? "auto"
      : requestedSelection;
  const [buckets, maxBucketTrend] = await Promise.all([
    getHttpRouteHistogram(filters, minutes),
    getHttpRouteMaxBucketByStep(filters, minutes, stepSelection),
  ]);
  const routeName = `${filters.method || "HTTP"} ${filters.path}`;
  const rangeLabel =
    minutes === 10080
      ? "7 天"
      : minutes === 1440
        ? "24 小时"
        : `${minutes / 60} 小时`;
  return (
    <main className="content metrics-page">
      <Link href="/http-metrics" className="back-link">
        <ArrowLeft size={15} />
        返回 HTTP 指标
      </Link>
      <div className="page-heading metrics-heading">
        <div>
          <h1>{routeName}</h1>
          <p>
            {filters.target_namespace || "未知命名空间"} /{" "}
            {filters.target_service || "未知服务"} · 最近 {rangeLabel}
          </p>
        </div>
        <HttpMetricsRangeSelect
          minutes={minutes}
          filters={filters}
          step={stepSelection}
        />
      </div>
      <section className="panel http-route-histogram-panel">
        <HttpLatencyHistogram buckets={buckets} minutes={minutes} />
      </section>
      <section className="panel http-route-histogram-panel">
        <HttpMaxBucketScatter
          points={maxBucketTrend.points}
          bucketLabels={maxBucketTrend.bucketLabels}
          start={maxBucketTrend.start}
          end={maxBucketTrend.end}
          step={maxBucketTrend.step}
        />
      </section>
    </main>
  );
}
