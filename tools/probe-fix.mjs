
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
const variants = {
  "A drop product name": clean.replace("through the DeepSeek Harness Web GUI whose URL", "through the Web GUI whose URL"),
  "B shorter sentence": clean.replace(/You are interacting with the user through the DeepSeek Harness Web GUI whose URL the runtime context names\./, "You are interacting with the user through a web GUI whose address the runtime context gives."),
};
for (const [k, v] of Object.entries(variants)) console.log(k, ":", (await rejected(v)) ? "REJECTED" : "ACCEPTED");
console.log("C repeat A (determinism):", (await rejected(variants["A drop product name"])) ? "REJECTED" : "ACCEPTED");
