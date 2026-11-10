
import { readFileSync } from "node:fs";
const LIB = "C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/host-heartbeat-SJaZ33tR.js";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } = await import("file:///" + LIB);
const { sanitizeChatBodyForCn } = await import("file:///C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/sanitize.mjs");
const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
const { system, toolDefs } = JSON.parse(readFileSync("C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/payload.json", "utf8"));

async function send(sysText, model = "deepseek-v4.1-flash") {
  const body = { model, stream: true, messages: [
    { role: "system", content: sysText },
    { role: "user", content: "Reply with the single word OK." } ], tools: toolDefs };
  const prepared = prepareChatBody(JSON.stringify(body));
  const patched = sanitizeChatBodyForCn(prepared).bodyJson;
  let r;
  try { r = await client.chatStream(credential, patched); } catch (e) { return "THROW:" + String(e).slice(0,100); }
  if (!r.ok) return "REJECTED http=" + r.status + " " + r.message.slice(0, 120);
  const reader = r.response.body.getReader();
  for (;;) { const { done } = await reader.read(); if (done) break; }
  return "ACCEPTED";
}
console.log("patched full prompt:", await send(system));
const clean = sanitizeChatBodyForCn(prepareChatBody(JSON.stringify({ model: "x", messages: [{ role: "system", content: system }] }))).bodyJson;
const cleanText = JSON.parse(clean).messages[0].content;
console.log("sanitized len:", cleanText.length, "(was", system.length + ")");
// bisect the sanitized text to find any remaining trigger
async function rejected(t) {
  const res = await send(t);
  return res.startsWith("REJECTED");
}
if (await rejected(cleanText)) {
  console.log("still rejected -> bisecting");
  let lo = 1, hi = cleanText.length;
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (await rejected(cleanText.slice(0, mid))) hi = mid; else lo = mid + 1; }
  console.log("shortest rejected prefix:", lo);
  console.log("tail:", JSON.stringify(cleanText.slice(Math.max(0, lo - 220), lo)));
} else {
  console.log("sanitized prompt is accepted");
}
