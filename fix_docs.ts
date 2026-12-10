import * as fs from "fs";

function fixFile(file: string) {
  let content = fs.readFileSync(file, "utf8");
  content = content.replace(/現況及尚未完成的權威競速／地面驗證/g, "現況及伺服器端權威競速／地面邊界驗證");
  fs.writeFileSync(file, content, "utf8");
}

fixFile("docs/packets/09_SERVER_ARCHITECTURE_NOTES.md");
fixFile("docs/packets/10_PACK_ARCHIVE_AND_ASSETS.md");
