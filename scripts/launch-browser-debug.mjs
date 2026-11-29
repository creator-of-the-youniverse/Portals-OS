import { spawn } from "node:child_process";
import fs from "node:fs";

const tmpDir = "C:\\Users\\toidi\\AppData\\Local\\Temp\\chrome_dev_profile";
fs.mkdirSync(tmpDir, { recursive: true });

console.log("Starting Chrome on port 9222 with profile", tmpDir);
const chrome = spawn("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
  "--remote-debugging-port=9222",
  `--user-data-dir=${tmpDir}`,
  "--headless=new",
  "--disable-gpu",
  "--no-first-run",
  "http://127.0.0.1:5174/",
], { stdio: "inherit" });

chrome.on("exit", (code) => {
  console.log("Chrome process exited with code", code);
});

setTimeout(async () => {
  try {
    const res = await fetch("http://127.0.0.1:9222/json/version");
    const data = await res.json();
    const wsUrl = data.webSocketDebuggerUrl;
    const path = wsUrl.substring(wsUrl.indexOf("/devtools/browser/"));
    const content = `9222\r\n${path}\r\n`;
    const target = "C:\\Users\\toidi\\AppData\\Local\\Google\\Chrome\\User Data\\DevToolsActivePort";
    fs.writeFileSync(target, content, "ascii");
    console.log("DevToolsActivePort successfully written pointing to", path);
  } catch (err) {
    console.error("Failed to write DevToolsActivePort:", err);
  }
}, 2500);

setInterval(() => {}, 10000);
