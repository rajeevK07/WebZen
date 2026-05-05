const fs = require('fs');
let idl = JSON.parse(fs.readFileSync('lib/webzen_idl.json', 'utf8'));
idl.instructions.forEach(ix => {
  if (ix.discriminator && ix.discriminator.length === 8) {
    console.log("Fixing discriminator for", ix.name);
    // Since we accidentally added another discriminator at the top of the keys:
    // JSON.parse keeps the LAST duplicate key by default!
    // So the wrong discriminator at the bottom of the object overrides the correct one!
    // Let's compute the correct one dynamically here and set it strictly.
    const crypto = require("crypto");
    const nameStr = ix.name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    const hash = crypto.createHash("sha256").update("global:" + nameStr).digest();
    ix.discriminator = Array.from(hash.slice(0, 8));
  }
});
fs.writeFileSync('lib/webzen_idl.json', JSON.stringify(idl, null, 2));
