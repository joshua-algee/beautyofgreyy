import { execFileSync } from "node:child_process";

// Removes only the throwaway test stack. WP_TEST_KEEP=1 keeps it for debugging.
export default function globalTeardown() {
  if (process.env.WP_TEST_KEEP) return;
  execFileSync(process.execPath, ["scripts/wp.mjs", "destroy", "--test"], {
    stdio: "inherit",
  });
}
