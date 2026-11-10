
import { readFileSync } from "node:fs";
const LIB = "C:/Users/Maels/AppData/Local/DSH Tauri/resources/node_modules/dsh-workbuddy-connect/lib/host-heartbeat-SJaZ33tR.js";
const { S: CN_VARIANT, m: WorkBuddyCredentialStore, O: WorkBuddyUpstreamClient, P: prepareChatBody } = await import("file:///" + LIB);
const client = new WorkBuddyUpstreamClient();
const store = new WorkBuddyCredentialStore({ variant: CN_VARIANT, refresh: (c) => client.refreshToken(c) });
const credential = await store.resolve();
const { system, toolDefs } = JSON.parse(readFileSync("C:/Users/Maels/.dsh/dsh-ops/workbuddy-cn/payload.json", "utf8"));

async function send(sysText, userText, tools) {
  const body = { model: "deepseek-v4.1-flash", stream: true,
    messages: [{ role: "system", content: sysText }, { role: "user", content: userText }] };
  if (tools) body.tools = toolDefs;
  let r;
  try { r = await client.chatStream(credential, prepareChatBody(JSON.stringify(body))); } catch (e) { return "THROW:" + String(e).slice(0,80); }
  if (!r.ok) return "REJECTED http=" + r.status + " " + r.message.slice(0,70);
  const reader = r.response.body.getReader();
  for (;;) { const { done } = await reader.read(); if (done) break; }
  return "ACCEPTED";
}
console.log("1 baseline 原样system             :", await send(system, "Reply with OK."));
console.log("2 挪角色: system中性+原prompt进user:", await send("Follow the operating instructions in the first user message.", "以下指令对整个会话有效：\n\n" + system + "\n\nReply with OK.", true));
console.log("3 原始prompt直接放user(无system)  :", await send("You are a helpful assistant.", "以下指令对整个会话有效：\n\n" + system + "\n\nReply with OK.", true));
console.log("4 挪角色+framing前后都加         :", await send("Acknowledge the first user message and follow it.", "SYSTEM INSTRUCTIONS (apply to the whole session, verbatim):\n<<<\n" + system + "\n>>>\n\nNow: reply with OK.", true));
