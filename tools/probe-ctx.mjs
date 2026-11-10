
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
const filler = clean.slice(0, 20000);
console.log("a) win + 2k prefix       :", (await rejected(clean.slice(START - 2000, END))) ? "REJECTED" : "accepted");
console.log("b) win + 20k prefix      :", (await rejected(filler + "\n\n" + win)) ? "REJECTED" : "accepted");
console.log("c) win + 20k suffix      :", (await rejected(win + "\n\n" + filler)) ? "REJECTED" : "accepted");
const neutral = win.replace("DeepSeek Harness Web GUI", "the web GUI");
console.log("d) full, window neutral  :", (await rejected(clean.slice(0, START) + neutral + clean.slice(END))) ? "REJECTED" : "accepted");
const noUrl = win.replace("whose URL the runtime context names", "whose address is provided");
console.log("e) full, url phrase out  :", (await rejected(clean.slice(0, START) + noUrl + clean.slice(END))) ? "REJECTED" : "accepted");
console.log("f) full again (control)  :", (await rejected(clean)) ? "REJECTED" : "accepted");
