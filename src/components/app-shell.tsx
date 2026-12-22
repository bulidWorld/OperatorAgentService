"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { BarChart3, Bell, Bot, Boxes, ChevronDown, Gauge, Layers3, Radio, Server, HardDrive, Database } from "lucide-react";

/** 将当前 URL 中的 scope 同步到共享侧栏状态。
 * @param onScopeChange 收到 Node/Pod 页面范围后的更新回调。
 * @returns 无可视内容；仅负责读取当前查询参数。
 */
function ScopeListener({ onScopeChange }: { onScopeChange: (scope: "nodes" | "pods") => void }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    onScopeChange(searchParams.get("scope") === "pods" ? "pods" : "nodes");
  }, [onScopeChange, searchParams]);
  return null;
}

/** 根据当前地址判断侧栏菜单是否对应当前页面。
 * @param pathname 当前路由路径。
 * @param href 菜单目标地址。
 * @returns 当前菜单匹配时返回 true。
 */
function isActive(pathname: string, href: string): boolean {
  if (href.startsWith("/?scope=")) return pathname === "/";
  const route = href.split("?")[0];
  return pathname === route || pathname.startsWith(`${route}/`);
}

/** 渲染跨页面共享的固定导航和统一内容框架。
 * @param children 当前路由页面内容。
 * @returns 固定左侧导航、页面标题栏及路由内容。
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [queryScope, setQueryScope] = useState<"nodes" | "pods">("nodes");
  const updateScope = useCallback((scope: "nodes" | "pods") => setQueryScope(scope), []);
  const scope = pathname.startsWith("/pods/") ? "pods" : queryScope;
  const title = pathname === "/" ? scope === "nodes" ? "节点监控" : "容器监控" : pathname.startsWith("/disk-monitor") ? "磁盘监控" : pathname.startsWith("/pods/") ? "容器详情" : pathname.startsWith("/nodes/") ? "节点详情" : pathname.startsWith("/alerts") ? "告警中心" : pathname.startsWith("/agent") ? "智能运维" : pathname.startsWith("/http-metrics") ? "接口监控" : pathname.startsWith("/jvm") ? "应用监控" : pathname.startsWith("/data-monitor") ? "数据监控" : "工作空间";
  const menu = [
    { href: "/?scope=nodes", label: "节点监控", icon: Server },
    { href: "/?scope=pods", label: "容器监控", icon: Boxes },
    { href: "/disk-monitor", label: "磁盘监控", icon: HardDrive },
    { href: "/http-metrics", label: "接口监控", icon: BarChart3 },
    { href: "/jvm", label: "应用监控", icon: Gauge },
    { href: "/data-monitor", label: "数据监控", icon: Database },
    { href: "/alerts", label: "告警中心", icon: Bell },
    { href: "/agent", label: "智能运维", icon: Bot },
  ];

  return (
    <div className="shell app-shell">
      <aside className="app-sidebar">
        <Link className="brand" href="/">
          <span className="brand-icon"><Layers3 size={23} /></span>
          智能运维<span className="brand-dot">•</span>
        </Link>
        <div className="workspace">
          <span className="workspace-icon">K</span>
          <div><b>Kubernetes</b><small>Infrastructure workspace</small></div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="工作空间菜单">
          {menu.map(({ href, label, icon: Icon }) => {
            const selected = isActive(pathname, href) && (href !== "/?scope=nodes" || scope === "nodes") && (href !== "/?scope=pods" || scope === "pods");
            return <Link key={href} href={href} title={label} aria-label={label} className={selected ? "selected" : ""} aria-current={selected ? "page" : undefined}>
              <Icon size={18} /><span className="app-nav-label">{label}</span>
            </Link>;
          })}
        </nav>
        <div className="side-bottom">
          <div className="source"><span className="status-dot" /><div><b>Prometheus</b><small>集群监控数据源</small></div><Radio size={16} /></div>
          <div className="side-foot"><span className="avatar">OP</span><div><b>运维工作空间</b><small>OperatorAgent / v1.0</small></div></div>
        </div>
      </aside>
      <div className="app-main">
        <header><div className="breadcrumbs">工作空间 <span>/</span> 集群监控 <span>/</span><b>{title}</b></div><span className="live-chip"><span className="status-dot" /> Kubernetes</span></header>
        {children}
      </div>
      <Suspense fallback={null}><ScopeListener onScopeChange={updateScope} /></Suspense>
    </div>
  );
}
