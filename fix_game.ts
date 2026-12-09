import * as fs from "fs";

const file = "server/src/handlers/game.ts";
let content = fs.readFileSync(file, "utf8");

content = content.replace(
  /const added = world\.db\.addInventoryItem\(accId, charId, itemId, quantity, days\);/,
  `// expireMs requires conversion from days. 0 days = 0 (permanent).
    const expireMs = days > 0 ? days * 86400000 : 0;
    const added = world.db.addInventoryItem(charId, itemId, quantity, expireMs);`
);

// We also don't need accId anymore here
content = content.replace(
  /const accId = sl\.session\.primary\.account\.id;\n    const charId = sl\.session\.primary\.character\.id;/,
  `const charId = sl.session.primary.character.id;`
);

fs.writeFileSync(file, content, "utf8");
console.log("Fixed game.ts");
