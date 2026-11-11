/**
 * relocate.mjs 单测：保真 / 幂等 / 可逆 / 只动消息 / 国际版不变。
 *   node tools/test-relocate.mjs
 */
import assert from "node:assert/strict";
import {
  relocate, unrelocate, relocateForCn, softenAssistantHistory,
  isRelocated, RELOCATED_MARKER, NEUTRAL_SYSTEM,
} from "../plugin/lib/relocate.mjs";

let pass = 0;
const ok = (name, fn) => { fn(); pass += 1; console.log("  ok  " + name); };

const SYS = "You are an AI agent powered by DeepSeek Harness.\n\nUse the read tool, never cat.";
const body = () => ({
  model: "deepseek-v4.1-flash",
  stream: true,
  messages: [
    { role: "system", content: SYS },
    { role: "user", content: "hello" },
  ],
  tools: [{ type: "function", function: { name: "read", description: "read a file" } }],
  tool_choice: "auto",
});

ok("搬走 system，原文进 user", () => {
  const out = relocate(body());
  assert.equal(out.changed, true);
  const [sys, user] = out.body.messages;
  assert.equal(sys.role, "system");
  assert.equal(sys.content, NEUTRAL_SYSTEM);
  assert.ok(user.content.includes(SYS), "原文必须完整出现在 user 里");
  assert.ok(isRelocated(user.content));
  assert.equal(out.movedChars, SYS.length);
});

ok("保真：user 里包含原文逐字节", () => {
  const out = relocate(body());
  assert.ok(out.body.messages[1].content.includes(SYS));
});

ok("幂等：连续两次结果一致", () => {
  const once = relocate(body()).body;
  const twice = relocate(once);
  assert.equal(twice.changed, false);
  assert.deepEqual(twice.body, once);
});

ok("只动消息：tools/tool_choice/model 不变", () => {
  const original = body();
  const out = relocate(original).body;
  assert.deepEqual(out.tools, original.tools);
  assert.equal(out.tool_choice, original.tool_choice);
  assert.equal(out.model, original.model);
  assert.equal(out.stream, original.stream);
});

ok("可逆：unrelocate 还原原文", () => {
  const out = relocate(body()).body;
  const back = unrelocate(out);
  assert.equal(back.messages[0].content, SYS);
  assert.equal(back.messages[1].content, "hello");
});

ok("无 system 时不改动", () => {
  const b = { messages: [{ role: "user", content: "hi" }] };
  assert.equal(relocate(b).changed, false);
});

ok("多段 system 内容也能搬运", () => {
  const b = {
    messages: [
      { role: "system", content: [{ type: "text", text: "A" }, { type: "text", text: "B" }] },
      { role: "user", content: "q" },
    ],
  };
  const out = relocate(b).body;
  assert.ok(out.messages[1].content.includes("A\n\nB"));
});

ok("relocateForCn 只返回字符串，且幂等", () => {
  const json = JSON.stringify(body());
  const one = relocateForCn(json);
  assert.equal(one.changed, true);
  const two = relocateForCn(one.bodyJson);
  assert.equal(two.changed, false);
  assert.equal(two.bodyJson, one.bodyJson);
});

ok("二级：assistant 历史打断是可见且幂等的", () => {
  const b = body();
  b.messages.splice(1, 0, { role: "assistant", content: "DeepSeek Harness is the channel." });
  const first = softenAssistantHistory(b);
  assert.equal(first.changed, true);
  const text = first.body.messages[1].content;
  assert.ok(!/DeepSeek\s+Harness/.test(text), "应被可见分隔符打断");
  assert.ok(text.includes("·"));
  const second = softenAssistantHistory(first.body);
  assert.equal(second.changed, false, "二次调用应无变化");
});

ok("无渠道词的 assistant 不动", () => {
  const b = body();
  b.messages.splice(1, 0, { role: "assistant", content: "Sure, doing that now." });
  assert.equal(softenAssistantHistory(b).changed, false);
});

ok("原始 JSON 解析失败时原样返回", () => {
  assert.equal(relocateForCn("{not json").bodyJson, "{not json");
});

console.log("\n" + pass + " 项通过");
