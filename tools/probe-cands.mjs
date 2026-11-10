
import { readFileSync } from "node:fs";
const LIB = "C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/pkg/lib/host-heartbeat-SJaZ33tR.js";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } = await import("file:///" + LIB);
const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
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
const cands = {
  "A harness-word": "DeepSeek Harness",
  "B webgui-phrase": "You are interacting with the user through the DeepSeek Harness Web GUI",
  "C webgui-short": "DeepSeek Harness Web GUI",
  "D gui-tail": "they mean this GUI.",
  "E inside-harness": "You are operating inside DeepSeek Harness.",
  "F gui-neutral": "You are interacting with the user through the web GUI whose URL is given.",
  "G ctrl": "You are a helpful assistant.",
};
for (const [k, v] of Object.entries(cands)) console.log(k, ":", (await rejected(v)) ? "REJECTED" : "accepted");
