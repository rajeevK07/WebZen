const crypto = require("crypto");
function getDisc(name) {
  const hash = crypto.createHash("sha256").update("global:" + name).digest();
  return Array.from(hash.slice(0, 8));
}
console.log("initializePlatform:", getDisc("initialize_platform"));
console.log("initializeProject:", getDisc("initialize_project"));
console.log("payForDeployment:", getDisc("pay_for_deployment"));
console.log("updateDeploymentHash:", getDisc("update_deployment_hash"));
console.log("markDeploymentFailed:", getDisc("mark_deployment_failed"));
console.log("updateProjectConfig:", getDisc("update_project_config"));
console.log("updatePlatformConfig:", getDisc("update_platform_config"));
