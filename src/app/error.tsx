"use client";

/** 在共享应用框架内展示页面加载错误并提供重试入口。
 * @param props.error Next.js 路由捕获到的页面异常。
 * @param props.reset 清除错误边界并重试渲染当前页面的回调。
 * @returns 页面内容区域内的错误提示。
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const message = error.message.startsWith("Minified React error")
    ? "服务暂时无法加载此页面，请检查数据源连接或稍后重试。"
    : error.message || "请求数据时发生错误，请稍后重试。";
  return (
    <main className="content">
      <section className="panel page-load-error" role="alert">
        <div className="eyebrow">PAGE LOAD ERROR</div>
        <h1>页面内容暂时无法加载</h1>
        <p>{message}</p>
        <button className="button" type="button" onClick={() => reset()}>重试</button>
      </section>
    </main>
  );
}
