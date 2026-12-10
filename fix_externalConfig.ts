import * as fs from "fs";

const file = "server/src/data/externalConfig.ts";
let content = fs.readFileSync(file, "utf8");

content = content.replace(
  /if \(root\.economy && typeof root\.economy\.aiBattleReward === "object" && root\.economy\.aiBattleReward !== null\) \{\n      const ar = root\.economy\.aiBattleReward as any;\n      econ\.aiBattleReward = \{ itemId: Math\.max\(1, Math\.trunc\(Number\(ar\.itemId\)\)\), quantity: Math\.max\(1, Math\.trunc\(Number\(ar\.quantity\)\)\), days: Math\.max\(0, Math\.trunc\(Number\(ar\.days\)\)\) \};\n    \}/g,
  `if ("aiBattleReward" in root.economy && root.economy.aiBattleReward !== undefined) {
      const arRaw = root.economy.aiBattleReward;
      if (!isRecord(arRaw)) throw new Error("economy.aiBattleReward must be an object");
      econ.aiBattleReward = {
        itemId: readInt(arRaw, "itemId", 1, MAX_U32_VAL, "economy.aiBattleReward"),
        quantity: readInt(arRaw, "quantity", 1, MAX_U32_VAL, "economy.aiBattleReward"),
        days: readInt(arRaw, "days", 0, 36500, "economy.aiBattleReward"),
      };
    }`
);

fs.writeFileSync(file, content, "utf8");
console.log("Fixed externalConfig.ts");
