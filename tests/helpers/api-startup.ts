// Self-hosted suites poll the health route every 100 ms. Loaded developer machines
// can allow more startup polls without changing request or application timeouts.
const requestedMs = Number(process.env.TEST_API_STARTUP_TIMEOUT_MS);
export const apiStartupPolls =
  Number.isSafeInteger(requestedMs) && requestedMs > 10000 ? Math.ceil(requestedMs / 100) : 100;
export const extraApiStartupMs = (apiStartupPolls - 100) * 100;
