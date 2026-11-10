#!/usr/bin/env node
/**
 * 兼容性验证：直接调用宿主的 evaluatePluginCompatibility() 判定插件 manifest。
 *
 *   node tools/probe-compat.mjs                     判定当前内核
 *   node tools/probe-compat.mjs 0.2.2-rc.1 ...      判定指定内核版本
 *
 * 不改任何文件、不启进程、不联网。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const manifestPath = join(here, "..", "plugin", "package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

const appBoot = process.env.DSH_APP_BOOT
  ?? "C:/Users/Maels/AppData/Roaming/dsh-tauri/dependencies/dsh/node_modules/@deepseek-ai/dsh-app-boot/lib/index.js";
const mod = await import("file:///" + appBoot);
const { evaluatePluginCompatibility, getDshRuntimeVersion } = mod;

const targets = process.argv.slice(2);
if (targets.length === 0) targets.push(getDshRuntimeVersion());

console.log("plugin :", manifest.name + "@" + manifest.version);
console.log("engines:", JSON.stringify(manifest.engines ?? "(none)"));
console.log("peers  :", Object.keys(manifest.peerDependencies ?? {}).filter((n) => n === "@deepseek-ai/dsh" || n.startsWith("@deepseek-ai/dsh-")).length, "dsh peer(s)");
console.log("");

let bad = 0;
for (const v of targets) {
  const issue = evaluatePluginCompatibility(manifest, {}, v);
  if (issue === undefined) {
    console.log("  dsh " + v.padEnd(14) + " OK       （无未满足要求）");
  } else {
    bad += 1;
    console.log("  dsh " + v.padEnd(14) + " REJECT   requirements=" + JSON.stringify(issue.requirements) + " exempted=" + issue.exempted);
  }
}
console.log("");
process.exitCode = bad === 0 ? 0 : 1;
