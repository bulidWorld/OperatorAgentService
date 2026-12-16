"use client";

import FaultAgent from "@/components/fault-agent";

/** 渲染 Agent 运维助手主内容。
 * @returns 助手介绍和聊天面板。
 */
export default function AgentOpsPage() {
  return (
    <main className="content">
      <div className="page-heading">
        <div><div className="eyebrow">KUBERNETES OPERATIONS</div><h1>Agent运维助手</h1><p>描述故障现象，查询告警与资源状态并分析原因</p></div>
      </div>
      <FaultAgent />
    </main>
  );
}
