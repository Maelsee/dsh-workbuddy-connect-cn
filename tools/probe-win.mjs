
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
const END = 34642, START = 34422;
const win = clean.slice(START, END);
console.log("occurrences of 'DeepSeek Harness':", (clean.match(/DeepSeek Harness/g) || []).length);
console.log("1) window alone          :", (await rejected(win)) ? "REJECTED" : "accepted");
console.log("2) full minus window     :", (await rejected(clean.slice(0, START) + "X" + clean.slice(END))) ? "REJECTED" : "accepted");
console.log("3) prefix 0..END         :", (await rejected(clean.slice(0, END))) ? "REJECTED" : "accepted");
console.log("4) prefix 0..START       :", (await rejected(clean.slice(0, START))) ? "REJECTED" : "accepted");
console.log("5) prefix 0..END-50      :", (await rejected(clean.slice(0, END - 50))) ? "REJECTED" : "accepted");
