/**
 * 国内版请求处理的三级策略编排。
 *
 *   ① 挪角色（默认，不猜指纹）
 *   ② 兜底：assistant 历史可见分隔符打断
 *   ③ 最后防线：0.7.9 时代的等义改写规则（sanitize.mjs）
 *
 * 只对 CN 端点启用；国际版调用本模块会原样返回。
 *
 * @module dsh-workbuddy-connect-cn/strategy
 */

import { sanitizeChatBodyForCn } from "./sanitize.mjs";
import { relocateForCn } from "./relocate.mjs";

/** 读取环境开关：DSH_WORKBUDDY_CN_STRATEGY = off | rewrite | relocate | relocate+soften */
function modeFromEnv() {
  const raw = (globalThis.process?.env?.DSH_WORKBUDDY_CN_STRATEGY ?? "").trim().toLowerCase();
  if (raw === "" || raw === "auto") return "auto";
  return raw;
}

/**
 * 应用一级策略，返回改写后的 JSON 字符串。
 * @param {string} bodyJson 已过 prepareChatBody 的请求体
 * @param {{ level: 1 | 2 | 3 }} options
 * @returns {{ bodyJson: string, applied: string[] }}
 */
export function applyLevel(bodyJson, options) {
  const level = options.level;
  if (level === 3) {
    const rewritten = sanitizeChatBodyForCn(bodyJson);
    return { bodyJson: rewritten.bodyJson, applied: rewritten.applied.map((id) => "rewrite:" + id) };
  }
  const moved = relocateForCn(bodyJson, { level: level === 2 ? 2 : 1 });
  return { bodyJson: moved.bodyJson, applied: moved.applied };
}

/**
 * 统一入口：按策略模式产出请求体。
 *
 * 命中 400 时的重试由 shim 驱动（见 index.js 的 CN-strategy 段），
 * 本模块只负责“给定级别产出体”，保持纯函数、可单测。
 *
 * @param {string} bodyJson
 * @param {{ region?: string, level?: 1 | 2 | 3 }} [options]
 * @returns {{ bodyJson: string, applied: string[], delegated: boolean }}
 */
export function applyCnStrategy(bodyJson, options = {}) {
  const region = options.region ?? "cn";
  if (region !== "cn") return { bodyJson, applied: [], delegated: false };

  const mode = modeFromEnv();
  if (mode === "off") return { bodyJson, applied: [], delegated: false };
  if (mode === "rewrite") {
    const out = applyLevel(bodyJson, { level: 3 });
    return { ...out, delegated: false };
  }

  const level = options.level ?? 1;
  const out = applyLevel(bodyJson, { level });
  return { ...out, delegated: false };
}

export default { applyCnStrategy, applyLevel };
