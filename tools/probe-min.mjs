
import { readFileSync } from "node:fs";
const LIB = "C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/host-heartbeat-SJaZ33tR.js";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } = await import("file:///" + LIB);
const { sanitizeChatBodyForCn } = await import("file:///C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/sanitize.mjs");
const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
const { system } = JSON.parse(readFileSync("C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/payload.json", "utf8"));
const clean = JSON.parse(sanitizeChatBodyForCn(prepareChatBody(JSON.stringify({ messages: [{ role: "system", content: system }] }))).bodyJson).messages[0].content;

async function rejected(t) {
  const body = { model: "deepseek-v4.1-flash", stream: true, messages: [
    { role: "system", content: t }, { role: "user", content: "OK" } ] };
  let r;
  try { r = await client.chatStream(credential, prepareChatBody(JSON.stringify(body))); } catch { return true; }
  if (!r.ok) return true;
  const reader = r.response.body.getReader();
  for (;;) { const { done } = await reader.read(); if (done) break; }
  return false;
}
const END = 34642;
console.log("TAIL:", JSON.stringify(clean.slice(END - 200, END)));
// find minimal start so [start,END) still rejected
let lo = END - 400, hi = END - 1;
if (await rejected(clean.slice(lo, END))) {
  while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (await rejected(clean.slice(mid, END))) lo = mid + 1; else hi = mid; }
  console.log("minimal window start:", lo, "len:", END - lo);
  console.log("TRIGGER:", JSON.stringify(clean.slice(lo - 5, END)));
} else {
  console.log("400-char window not rejected; trigger is longer-range");
}
