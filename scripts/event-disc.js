const crypto = require("crypto");
function getDisc(name) {
  const hash = crypto.createHash("sha256").update("event:" + name).digest();
  return Array.from(hash.slice(0, 8));
}
console.log("ProjectInitialized:", getDisc("ProjectInitialized"));
console.log("DeploymentTriggered:", getDisc("DeploymentTriggered"));
console.log("DeploymentComplete:", getDisc("DeploymentComplete"));
console.log("DeploymentFailed:", getDisc("DeploymentFailed"));
