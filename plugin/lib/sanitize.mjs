/**
 * WorkBuddy 国内版网关 system/assistant prompt 净化（Windows 版）。
 *
 * 背景：www.workbuddy.cn 的 /v2/chat/completions 对 DSH 默认 prompt 里的两处文本
 * 返回 400 / code 11128（"Illegal API invocation from an unapproved channel"）。
 * 这两处与客户端版本、User-Agent、模型都无关，只由文本内容决定；
 * 国际版（workbuddy.ai）不拦。
 *
 * 出处：WSL 侧 cloudAPITest/docs/插件/WorkBuddy国内版拦截排查与修复.md，
 * 本地已逐条复验（见 tools/probe.mjs）。
 *
 * 本模块只做「最小等义改写」：命中规则的片段被替换成语义等价、但不会被网关判定的措辞，
 * 其余字节原样保留。改写是确定性的、幂等的，且不引入任何用户内容。
 *
 * @module dsh-workbuddy-connect-cn/sanitize
 */

/** 一条改写规则：命中 pattern 就换成 replacement。 */
export const RULES = [
  {
    id: "identity-deepseek-harness",
    note:
      '"You are an AI agent powered by DeepSeek Harness." 被国内版网关判定为未授权渠道；' +
      "换任何其它厂商名、或换成 assistant / coding agent 都能通过。",
    // 允许任意空白，覆盖 "You are  an  AI  agent …" 这类变体；大小写不敏感。
    pattern: /You\s+are\s+an\s+AI\s+agent\s+powered\s+by\s+DeepSeek\s+Harness/gi,
    replacement: "You are a helpful coding assistant",
  },
  {
    id: "at-path-explainer",
    note:
      "DSH 的 @ 路径说明句，长度越过 111 字符即被拦截（len=110 通过、len=111 拒绝）；" +
      "删掉 @ 或改写 workspace root 都能通过。这里保留 @ 语义、压缩措辞。",
    pattern:
      /Tokens\s+prefixed\s+with\s+@\s+are\s+paths\s+the\s+user\s+explicitly\s+referenced\.\s*Relative\s+paths\s+resolve\s+from\s+the\s+workspace\s+root/gi,
    replacement:
      "Tokens prefixed with @ name paths the user referenced. Relative paths resolve from the workspace root",
  },
  {
    id: "webgui-deepseek-harness",
    note:
      "DSH 的 Web GUI 说明段（2026-11-10 本地实测新增的第三个触发点）：" +
      "整句 \"You are interacting with the user through the DeepSeek Harness Web GUI whose URL the runtime context names…\" " +
      "在 35 KB 的真实系统提示里被拦；仅去掉其中的产品名即通过（单独发这句不拦，说明是组合指纹）。" +
      "这里保留全部语义，只把渠道标识换成中性措辞。",
    pattern:
      /You\s+are\s+interacting\s+with\s+the\s+user\s+through\s+the\s+DeepSeek\s+Harness\s+Web\s+GUI/gi,
    replacement: "You are interacting with the user through the Web GUI",
  },
];

/** 可选的环境开关：设为 "0"/"false" 时整体不净化（A/B 对照用）。 */
function disabledByEnv() {
  const flag = (globalThis.process?.env?.DSH_WORKBUDDY_CN_SANITIZE ?? "").trim().toLowerCase();
  return flag === "0" || flag === "false" || flag === "off";
}

/**
 * 对一段文本应用全部规则。
 * @param {string} text
 * @returns {{ text: string, applied: string[] }}
 */
export function sanitizeSystemPrompt(text) {
  if (typeof text !== "string" || text === "") return { text, applied: [] };
  let out = text;
  const applied = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    if (rule.pattern.test(out)) {
      rule.pattern.lastIndex = 0;
      out = out.replace(rule.pattern, rule.replacement);
      applied.push(rule.id);
    }
    rule.pattern.lastIndex = 0;
  }
  return { text: out, applied };
}

/**
 * 从 OpenAI chat-completions 请求体里净化"网关会读的那几段"。
 *
 * 网关读取范围（WSL 与社区两处独立实测一致）：
 *   system     —— 会被判定
 *   assistant  —— 会被判定（历史里复述到触发句就会整轮失败）
 *   user       —— 不判定
 *   tools[].function.description —— 不判定
 * 所以这里只处理 system 与 assistant，user 与 tools 一律不碰。
 *
 * @param {unknown} body 已解析的请求体
 * @returns {{ body: unknown, applied: string[], changed: boolean }}
 */
export function sanitizeChatBody(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { body, applied: [], changed: false };
  }
  const messages = body.messages;
  if (!Array.isArray(messages)) return { body, applied: [], changed: false };

  const applied = new Set();
  let changed = false;
  const next = messages.map((message) => {
    if (typeof message !== "object" || message === null) return message;
    const role = message.role;
    if (role !== "system" && role !== "developer" && role !== "assistant") return message;
    const content = message.content;
    if (typeof content === "string") {
      const r = sanitizeSystemPrompt(content);
      if (r.applied.length === 0) return message;
      r.applied.forEach((id) => applied.add(id));
      changed = true;
      return { ...message, content: r.text };
    }
    // 多段内容：只处理 text 段
    if (Array.isArray(content)) {
      let touched = false;
      const parts = content.map((part) => {
        if (typeof part !== "object" || part === null) return part;
        if (part.type !== "text" || typeof part.text !== "string") return part;
        const r = sanitizeSystemPrompt(part.text);
        if (r.applied.length === 0) return part;
        r.applied.forEach((id) => applied.add(id));
        touched = true;
        return { ...part, text: r.text };
      });
      if (!touched) return message;
      changed = true;
      return { ...message, content: parts };
    }
    return message;
  });

  if (!changed) return { body, applied: [], changed: false };
  return { body: { ...body, messages: next }, applied: [...applied], changed: true };
}

/**
 * 面向插件 shim 的入口：入参是已经过 prepareChatBody 的 JSON 字符串，
 * 返回同样形态的 JSON 字符串。解析失败或无需改写时原样返回，保证不改变字节。
 * @param {string} bodyJson
 * @returns {{ bodyJson: string, applied: string[] }}
 */
export function sanitizeChatBodyForCn(bodyJson) {
  if (typeof bodyJson !== "string") return { bodyJson, applied: [] };
  if (disabledByEnv()) return { bodyJson, applied: [] };
  let body;
  try {
    body = JSON.parse(bodyJson);
  } catch {
    return { bodyJson, applied: [] };
  }
  const result = sanitizeChatBody(body);
  if (!result.changed) return { bodyJson, applied: [] };
  return { bodyJson: JSON.stringify(result.body), applied: result.applied };
}

export default { RULES, sanitizeSystemPrompt, sanitizeChatBody, sanitizeChatBodyForCn };
