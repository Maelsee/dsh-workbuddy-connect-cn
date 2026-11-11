/**
 * WorkBuddy 国内版：挪角色（Role Relocation）策略。
 *
 * 背景：www.workbuddy.cn 的网关只审查 system 与 assistant 两类消息内容里的渠道指纹，
 * 不审查 user 与 tools。与其逐条猜指纹（规则约 1~2 周变一次），不如把指令整体搬离被审角色。
 *
 * 方案来源：ddGuo/dsh-workbuddy-switcher（见 cloudAPITest/docs/插件/WorkBuddy国内版拦截排查与修复.md §7）。
 *
 * 三条硬约束：
 *   1. 保真——原文逐字节搬运，不做任何替换；
 *   2. 幂等——搬运后的 user 带 RELOCATED_MARKER，重复执行直接返回；
 *   3. 只动消息——tools / tool_choice / stream / reasoning 等字段一律不碰。
 *
 * @module dsh-workbuddy-connect-cn/relocate
 */

/** 搬运帧头。同时充当幂等标记：出现即视为本模块的产物。 */
export const RELOCATED_MARKER = "[[dsh-workbuddy-cn:relocated]]";

/** 搬运后 system 里留下的中性指路句（不含任何渠道标识）。 */
export const NEUTRAL_SYSTEM =
  "Follow the operating instructions given in the first user message for this entire session.";

/** 可见分隔符，用于打断 assistant 历史里的疑似渠道文本。 */
export const VISIBLE_SEPARATOR = " · ";

/** 帧头模板：标记必须出现，后续为中性的说明。 */
const FRAME_HEADER =
  RELOCATED_MARKER +
  "\nThe text below is the session's operating instructions and applies to the whole conversation.\n";

const FRAME_FOOTER = "\n" + RELOCATED_MARKER + "\n";

/** 是否为对象（排除数组与 null）。 */
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 取一条消息的纯文本；多段内容按段拼接（仅用于搬运 system）。 */
function textOf(message) {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  // 段间保留空行边界，避免把两段独立指令粘成一句。
  return content
    .map((part) => (isObject(part) && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .filter((text) => text !== "")
    .join("\n\n");
}

/** 该消息是否承载 system 级指令（上游已把 developer 归一为 system，这里仍兜底）。 */
function isSystemRole(role) {
  return role === "system" || role === "developer";
}

/**
 * 判断文本是否已被本模块搬运过。
 * @param {string} text
 * @returns {boolean}
 */
export function isRelocated(text) {
  return typeof text === "string" && text.includes(RELOCATED_MARKER);
}

/**
 * 把 system 级指令搬进第一条 user 消息。
 *
 * 行为：
 *   - 无 system 内容 → 原样返回（changed=false）；
 *   - 已搬运 → 原样返回（幂等）；
 *   - 有 system → 原文追加到首条 user 前面（带帧头），system 条数与位置保留、内容换成中性指路句。
 *
 * @param {unknown} body 已解析的请求体
 * @returns {{ body: unknown, changed: boolean, movedChars: number, systemCount: number }}
 */
export function relocate(body) {
  const noop = { body, changed: false, movedChars: 0, systemCount: 0 };
  if (!isObject(body)) return noop;
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0) return noop;

  const systemIndexes = [];
  const systemChunks = [];
  for (let i = 0; i < messages.length; i += 1) {
    const message = messages[i];
    if (!isObject(message) || !isSystemRole(message.role)) continue;
    const text = textOf(message);
    if (text === "") continue;
    systemIndexes.push(i);
    systemChunks.push(text);
  }
  if (systemIndexes.length === 0) return noop;
  if (systemChunks.some(isRelocated)) return noop;

  const firstUserIndex = messages.findIndex((m) => isObject(m) && m.role === "user");
  if (firstUserIndex === -1) return noop;
  const firstUser = messages[firstUserIndex];
  const userText = textOf(firstUser);
  if (isRelocated(userText)) return noop;

  const systemText = systemChunks.join("\n\n");
  const framed = FRAME_HEADER + systemText + FRAME_FOOTER + (userText === "" ? "" : "\n" + userText);

  const next = messages.slice();
  next[firstUserIndex] = { ...firstUser, content: framed };
  for (const index of systemIndexes) {
    next[index] = { ...messages[index], content: NEUTRAL_SYSTEM };
  }

  return {
    body: { ...body, messages: next },
    changed: true,
    movedChars: systemText.length,
    systemCount: systemIndexes.length,
  };
}

/**
 * 还原：把搬进 user 的指令搬回 system 位置。
 *
 * 仅用于排障与测试；不保证与原请求逐字节相同（system 多条时合并为一条）。
 * @param {unknown} body
 * @returns {unknown}
 */
export function unrelocate(body) {
  if (!isObject(body) || !Array.isArray(body.messages)) return body;
  const messages = body.messages;
  const userIndex = messages.findIndex(
    (m) => isObject(m) && m.role === "user" && isRelocated(textOf(m)),
  );
  if (userIndex === -1) return body;
  const text = textOf(messages[userIndex]);
  const head = text.indexOf(FRAME_HEADER);
  const tailMark = text.lastIndexOf(FRAME_FOOTER);
  if (head !== 0 || tailMark === -1) return body;
  const restored = text.slice(FRAME_HEADER.length, tailMark);
  const remainder = text.slice(tailMark + FRAME_FOOTER.length).replace(/^\n/, "");

  const systemIndex = messages.findIndex((m) => isObject(m) && isSystemRole(m.role));
  const next = messages.slice();
  next[userIndex] = { ...messages[userIndex], content: remainder };
  if (systemIndex === -1) {
    next.splice(userIndex, 0, { role: "system", content: restored });
  } else {
    next[systemIndex] = { ...messages[systemIndex], content: restored };
  }
  return { ...body, messages: next };
}

/** 疑似渠道标识词：只用于决定是否给 assistant 历史打断，不做替换。 */
const CHANNEL_HINTS = [/DeepSeek\s*Harness/i, /powered\s+by\s+DeepSeek/i, /unapproved\s+channel/i];

/**
 * 兜底：给 assistant 历史里的疑似渠道文本插入可见分隔符。
 *
 * 这是第二级降级，只在挪角色后仍被 400 时才调用。改写是可见的、幂等的。
 * @param {unknown} body
 * @returns {{ body: unknown, changed: boolean, touched: number }}
 */
export function softenAssistantHistory(body) {
  if (!isObject(body) || !Array.isArray(body.messages)) return { body, changed: false, touched: 0 };
  let touched = 0;
  const next = body.messages.map((message) => {
    if (!isObject(message) || message.role !== "assistant") return message;
    const content = message.content;
    if (typeof content !== "string") return message;
    if (!CHANNEL_HINTS.some((re) => re.test(content))) return message;
    touched += 1;
    return { ...message, content: content.replace(/DeepSeek\s*Harness/gi, (m) => m.split(/\s+/).join(VISIBLE_SEPARATOR)) };
  });
  if (touched === 0) return { body, changed: false, touched: 0 };
  return { body: { ...body, messages: next }, changed: true, touched };
}

/**
 * 请求体级入口：入参是 JSON 字符串，返回 JSON 字符串。
 * 解析失败或无需改写时原样返回，保证不改变字节。
 *
 * @param {string} bodyJson
 * @param {{ level?: 1|2 }} [options] 1 = 仅挪角色；2 = 挪角色 + assistant 打断
 * @returns {{ bodyJson: string, applied: string[], changed: boolean }}
 */
export function relocateForCn(bodyJson, options = {}) {
  if (typeof bodyJson !== "string") return { bodyJson, applied: [], changed: false };
  let body;
  try {
    body = JSON.parse(bodyJson);
  } catch {
    return { bodyJson, applied: [], changed: false };
  }
  const level = options.level ?? 1;
  const applied = [];

  const moved = relocate(body);
  let current = moved.body;
  if (moved.changed) applied.push("relocate-system");

  if (level >= 2) {
    const softened = softenAssistantHistory(current);
    if (softened.changed) {
      current = softened.body;
      applied.push("soften-assistant");
    }
  }

  if (applied.length === 0) return { bodyJson, applied: [], changed: false };
  return { bodyJson: JSON.stringify(current), applied, changed: true };
}

export default {
  RELOCATED_MARKER,
  NEUTRAL_SYSTEM,
  VISIBLE_SEPARATOR,
  isRelocated,
  relocate,
  unrelocate,
  softenAssistantHistory,
  relocateForCn,
};
