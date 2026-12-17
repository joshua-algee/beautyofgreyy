// Local WordPress control (Docker Compose). Usage: node scripts/wp.mjs <command> [--test]
//   setup    create the env file if missing, start, install WordPress, activate
//            the plugin and create the Photo Manager account (idempotent)
//   start    start the containers           stop   stop them (data is kept)
//   status   list containers                logs   follow WordPress logs
//   cli ...  run WP-CLI, e.g. `npm run wp:cli -- user list`
//   destroy  --test only: remove the throwaway test stack and its volumes
// --test targets a separate stack (own project, port and volumes) used by
// `npm run test:wp`; normal commands never delete volumes.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COMPOSE_FILE = join(ROOT, "wordpress", "compose.yaml");
const EXAMPLE = join(ROOT, "wordpress", "env.example");

export const STACKS = {
  dev: {
    project: "beautyofgreyy-wp",
    envFile: join(ROOT, "wordpress", "local.env"),
    port: null, // from the env file
  },
  test: {
    project: "beautyofgreyy-wp-test",
    envFile: join(ROOT, ".cache", "wp-test", "test.env"),
    port: "8089",
  },
};

/** @param {string} file */
export function readEnvFile(file) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

/** Copies env.example, filling empty secrets with random values. */
function ensureEnvFile(/** @type {typeof STACKS.dev} */ stack) {
  if (existsSync(stack.envFile)) return false;
  const lines = readFileSync(EXAMPLE, "utf8")
    .split(/\r?\n/)
    .map((line) => {
      if (/^WP_[A-Z_]*PASSWORD=$/.test(line)) {
        return line + randomBytes(18).toString("base64url");
      }
      if (stack.port && line.startsWith("WP_PORT=")) {
        return `WP_PORT=${stack.port}`;
      }
      return line;
    });
  mkdirSync(dirname(stack.envFile), { recursive: true });
  writeFileSync(stack.envFile, lines.join("\n"), { mode: 0o600 });
  return true;
}

function composeEnv(/** @type {typeof STACKS.dev} */ stack) {
  return { ...process.env, ...readEnvFile(stack.envFile) };
}

function compose(stack, args, opts = {}) {
  const res = spawnSync(
    "docker",
    ["compose", "-p", stack.project, "-f", COMPOSE_FILE, ...args],
    { stdio: "inherit", env: composeEnv(stack), ...opts },
  );
  if (res.error) throw res.error;
  return res.status ?? 1;
}

function mustCompose(stack, args) {
  const status = compose(stack, args);
  if (status !== 0) {
    throw new Error(`docker compose ${args.join(" ")} exited ${status}`);
  }
}

/** Runs WP-CLI in a throwaway container; returns trimmed stdout. */
export function wpCli(stack, args, { check = true } = {}) {
  try {
    return execFileSync(
      "docker",
      [
        "compose",
        "-p",
        stack.project,
        "-f",
        COMPOSE_FILE,
        "run",
        "--rm",
        "--no-deps",
        "-T",
        "cli",
        "wp",
        ...args,
      ],
      {
        env: composeEnv(stack),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
  } catch (err) {
    if (check) {
      const shown = args.map((a) => a.replace(/(pass\w*=).*/i, "$1***"));
      throw new Error(`wp ${shown.join(" ")} failed:\n${err.stderr || err}`, {
        cause: err,
      });
    }
    return null;
  }
}

async function waitForHttp(url, timeoutMs = 180_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

export async function setup(stack) {
  const created = ensureEnvFile(stack);
  const env = readEnvFile(stack.envFile);
  const url = `http://localhost:${env.WP_PORT}`;
  mustCompose(stack, ["up", "-d", "--wait", "db", "wordpress"]);
  await waitForHttp(`${url}/wp-login.php`);

  // The uploads volume is created root-owned; WordPress runs as www-data.
  mustCompose(stack, [
    "exec",
    "-T",
    "-u",
    "root",
    "wordpress",
    "chown",
    "www-data:www-data",
    "/var/www/html/wp-content/uploads",
  ]);

  if (wpCli(stack, ["core", "is-installed"], { check: false }) === null) {
    wpCli(stack, [
      "core",
      "install",
      `--url=${url}`,
      "--title=Beautyofgreyy CMS",
      `--admin_user=${env.WP_ADMIN_USER}`,
      `--admin_password=${env.WP_ADMIN_PASSWORD}`,
      `--admin_email=${env.WP_ADMIN_EMAIL}`,
      "--skip-email",
    ]);
  }
  // Application passwords are off everywhere except these local Docker stacks
  // (the integration tests authenticate with them); see includes/hardening.php.
  wpCli(stack, ["config", "set", "BOG_ALLOW_APP_PASSWORDS", "true", "--raw"]);
  wpCli(stack, ["rewrite", "structure", "/%postname%/"]);
  wpCli(stack, ["plugin", "activate", "beautyofgreyy-cms"]);
  wpCli(stack, ["bog", "install"]); // idempotent: syncs role caps and fixed entries

  const client = env.WP_CLIENT_USER;
  if (wpCli(stack, ["user", "get", client, "--field=ID"], { check: false })) {
    wpCli(stack, [
      "user",
      "update",
      client,
      `--user_pass=${env.WP_CLIENT_PASSWORD}`,
      "--role=bog_photo_manager",
      "--skip-email",
    ]);
  } else {
    wpCli(stack, [
      "user",
      "create",
      client,
      env.WP_CLIENT_EMAIL,
      "--role=bog_photo_manager",
      `--user_pass=${env.WP_CLIENT_PASSWORD}`,
    ]);
  }

  console.log(`
WordPress is ready: ${url}/wp-admin/
  Photo Manager login: ${client} (password in ${stack.envFile})
  Administrator login: ${env.WP_ADMIN_USER}${created ? "\n  Created a new env file with random passwords." : ""}
Build the site from it:  $env:WORDPRESS_URL="${url}"; npm run build`);
  return { url, env };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const isTest = rest.includes("--test");
  const args = rest.filter((a) => a !== "--test");
  const stack = isTest ? STACKS.test : STACKS.dev;
  if (command !== "setup" && !existsSync(stack.envFile)) {
    throw new Error(`No ${stack.envFile}; run \`npm run wp:setup\` first.`);
  }
  switch (command) {
    case "setup":
      await setup(stack);
      break;
    case "start":
      mustCompose(stack, ["up", "-d", "--wait", "db", "wordpress"]);
      console.log(
        `WordPress: http://localhost:${readEnvFile(stack.envFile).WP_PORT}/wp-admin/`,
      );
      break;
    case "stop":
      mustCompose(stack, ["stop"]);
      break;
    case "status":
      mustCompose(stack, ["ps"]);
      break;
    case "logs":
      compose(stack, ["logs", "-f", "wordpress"]);
      break;
    case "cli":
      process.exitCode = compose(stack, [
        "run",
        "--rm",
        "--no-deps",
        "cli",
        "wp",
        ...args,
      ]);
      break;
    case "destroy":
      if (!isTest) {
        throw new Error(
          "destroy only removes the --test stack. Client data is never deleted by a script (see docs/cms.md).",
        );
      }
      mustCompose(stack, ["down", "-v", "--remove-orphans"]);
      break;
    default:
      console.log(
        readFileSync(fileURLToPath(import.meta.url), "utf8").split(
          "\nimport",
        )[0],
      );
      process.exitCode = command ? 1 : 0;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
