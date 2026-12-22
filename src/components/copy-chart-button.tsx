"use client";
import { useState } from "react";
import { Copy, Check } from "lucide-react";

/** 复制图表数据并显示短暂的操作结果。
 * @param text 包含图表信息、坐标轴说明和数据表格的完整文本。
 * @returns 图表左上角的复制按钮。
 */
export default function CopyChartButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  /** 将图表数据写入系统剪贴板。
   * @returns 剪贴板写入完成后更新按钮状态。
   */
  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          if (!fallbackCopy()) throw new Error("浏览器拒绝复制剪贴板");
        }
      } else {
        if (!fallbackCopy()) throw new Error("浏览器拒绝复制剪贴板");
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  /** 在非安全上下文中使用旧式选区复制接口写入剪贴板。
   * @returns 复制成功时返回 true，否则返回 false。
   */
  const fallbackCopy = () => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const success = document.execCommand("copy");
    document.body.removeChild(textarea);
    return success;
  };
  return <button type="button" className="chart-copy-button" onClick={() => void copy()} aria-label="复制图表数据" title={copied ? "已复制图表数据" : "复制图表数据"}>
    {copied ? <Check size={11} /> : <Copy size={11} />}
  </button>;
}
