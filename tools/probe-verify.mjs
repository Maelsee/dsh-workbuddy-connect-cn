
import { readFileSync } from "node:fs";
const LIB = "C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/host-heartbeat-SJaZ33tR.js";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } = await import("file:///" + LIB);
const { sanitizeChatBodyForCn, RULES } = await import("file:///C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/sanitize.mjs");
const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
const { system, toolDefs } = JSON.parse(readFileSync("C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/payload.json", "utf8"));
async function send(body) {
  let r;
  try { r = await client.chatStream(credential, prepareChatBody(JSON.stringify(body))); } catch (e) { return "THROW:" + String(e).slice(0,100); }
  if (!r.ok) return "REJECTED http=" + r.status + " " + r.message.slice(0, 100);
  const reader = r.response.body.getReader();
  for (;;) { const { done } = await reader.read(); if (done) break; }
  return "ACCEPTED";
}
const body = { model: "deepseek-v4.1-flash", stream: true, tools: toolDefs,
  messages: [{ role: "system", content: system }, { role: "user", content: "Reply with the single word OK." }] };
const rawPrepared = prepareChatBody(JSON.stringify(body));
const out = sanitizeChatBodyForCn(rawPrepared);
console.log("rules:", RULES.map(r => r.id).join(","));
console.log("applied:", out.applied.join(","));
console.log("control (unsanitized):", await send(JSON.parse(rawPrepared)));
console.log("patched  (sanitized) :", await send(JSON.parse(out.bodyJson)));
console.log("idempotent:", sanitizeChatBodyForCn(out.bodyJson).bodyJson === out.bodyJson);
// multi-turn: assistant echoes original wording
const body2 = JSON.parse(JSON.stringify(body));
body2.messages.splice(1, 0, { role: "assistant", content: "Understood. You are an AI agent powered by DeepSeek Harness." });
const out2 = sanitizeChatBodyForCn(prepareChatBody(JSON.stringify(body2)));
console.log("multi-turn patched   :", await send(JSON.parse(out2.bodyJson)));
