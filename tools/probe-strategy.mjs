/**
 * 端到端：真实系统提示 + 真实凭据 → 三级策略逐级验证。
 * 必须在“已安装且依赖齐全”的插件目录运行（见 INSTALLED 常量）。
 */
import { readFileSync } from "node:fs";
const INSTALLED = process.env.WB_LIB
  ?? "C:/Users/Maels/AppData/Local/DSH Tauri/resources/node_modules/dsh-workbuddy-connect/lib";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } =
  await import("file:///" + INSTALLED + "/host-heartbeat-SJaZ33tR.js");
const { applyCnStrategy } = await import("file:///" + INSTALLED + "/strategy.mjs");
const { relocate, unrelocate } = await import("file:///" + INSTALLED + "/relocate.mjs");

const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
const { system, toolDefs } = JSON.parse(readFileSync(new URL("./payload.json", import.meta.url), "utf8"));

async function send(bodyJson) {
  let r;
  try { r = await client.chatStream(credential, bodyJson); } catch (e) { return "THROW:" + String(e).slice(0, 90); }
  if (!r.ok) return "REJECTED http=" + r.status + " " + r.message.slice(0, 60);
  const reader = r.response.body.getReader();
  for (;;) { const { done } = await reader.read(); if (done) break; }
  return "ACCEPTED";
}
const base = () => ({
  model: "deepseek-v4.1-flash", stream: true, tools: toolDefs,
  messages: [{ role: "system", content: system }, { role: "user", content: "Reply with the single word OK." }],
});

console.log("plugin version:", JSON.parse(readFileSync(INSTALLED + "/../package.json", "utf8")).version);
console.log("system chars:", system.length);
const raw = prepareChatBody(JSON.stringify(base()));
console.log("① 对照（不处理）        :", await send(raw));
for (const level of [1, 2, 3]) {
  const out = applyCnStrategy(raw, { region: "cn", level });
  console.log("② level " + level + " (" + (out.applied.join(",") || "none").padEnd(24) + "):", await send(out.bodyJson));
}
const multi = base();
multi.messages.splice(1, 0, { role: "assistant", content: "Understood. You are an AI agent powered by DeepSeek Harness." });
const multiRaw = prepareChatBody(JSON.stringify(multi));
console.log("③ 多轮 对照             :", await send(multiRaw));
console.log("④ 多轮 level 1          :", await send(applyCnStrategy(multiRaw, { region: "cn", level: 1 }).bodyJson));
console.log("⑤ 多轮 level 2          :", await send(applyCnStrategy(multiRaw, { region: "cn", level: 2 }).bodyJson));

const moved = relocate(JSON.parse(raw)).body;
console.log("\n保真（原文逐字节在 user 内）:", moved.messages[1].content.includes(system));
console.log("可逆（unrelocate 还原）     :", unrelocate(moved).messages[0].content === system);
console.log("国际版原样返回              :", applyCnStrategy(raw, { region: "global" }).bodyJson === raw);
