"use client";

import { useCallback, useEffect } from "react";
import { X } from "lucide-react";
import FaultAgent from "@/components/fault-agent";

/** 在侧边抽屉中复用 Agent 运维助手及其执行时间线。
 * @param alertId 当前需要诊断的告警 ID。
 * @param onClose 关闭诊断抽屉的回调。
 * @returns 告警诊断抽屉及复用的 Agent 聊天面板。
 */
export default function AlertDiagnosticDialog({
  alertId,
  onClose,
}: {
  alertId: number;
  onClose: () => void;
}) {
  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    /** 监听 Escape 并关闭诊断抽屉。
     * @param event 浏览器键盘事件。
     * @returns 按下 Escape 时触发关闭回调。
     */
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close]);

  return (
    <div
      className="alert-modal-backdrop diagnostic-drawer-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        className="alert-modal diagnostic-modal diagnostic-agent-modal"
        role="dialog"
        aria-modal="false"
        aria-labelledby="diagnostic-title"
      >
        <div className="alert-modal-heading">
          <div>
            <span className="eyebrow">FAULT DIAGNOSIS · ALERT #{alertId}</span>
            <h2 id="diagnostic-title">告警诊断</h2>
          </div>
          <button className="icon-button" aria-label="关闭" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div className="diagnostic-copilot-chat">
          <FaultAgent diagnosticAlertId={alertId} inDialog />
        </div>
      </section>
    </div>
  );
}
