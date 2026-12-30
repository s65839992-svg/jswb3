import {checkRelease} from "./staging-schema.mjs";
import { checkedBindings } from "./staging-bindings.mjs";
import { readFile } from "node:fs/promises";

const endpoint = "https://api.cloudflare.com/client/v4/accounts/3f936d5e498e806fb6f514c7436dd091/workers/scripts/jswb3-staging/";
checkRelease(process.env);
const token = process.env.STAGING_WORKER_TOKEN;
if (!token || !process.env.GITHUB_SHA) throw Error("Missing staging deployment context");

async function request(path, body) {
  const headers = { Authorization: "Bearer " + token };
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(endpoint + path, {
    method: body ? "POST" : "GET", headers, body, redirect: "error", signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw Error("Cloudflare " + path + " " + response.status + " codes " + data.errors?.map(error => error.code));
  }
  return data.result;
}

async function activeVersion() {
  const { deployments } = await request("deployments");
  const versions = deployments[0].versions;
  if (versions.length !== 1 || versions[0].percentage !== 100) throw Error("Unexpected staging traffic split");
  return versions[0].version_id;
}

const previous = await activeVersion();
const { items } = await request("versions");
if (items[0].id !== previous) throw Error("Review unpublished staging version before inheriting bindings");
const { bindings } = await request("settings");
if (!bindings.some(binding => binding.name === "DB" && binding.type === "d1" &&
    binding.id === "74069c96-e73b-4f8d-b4d5-29aed62a6c99")) throw Error("Unexpected staging D1");
const script = await readFile(".cloudflare/output/v1/workers/default/bundle/index.js");
const metadata = {
  main_module: "index.js", compatibility_date: "2026-12-10", compatibility_flags: ["nodejs_compat"],
  annotations: { "workers/commit_sha": process.env.GITHUB_SHA },
  bindings: checkedBindings(bindings),
};
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify(metadata)], {type:"application/json"}));
form.append("index.js", new Blob([script], {type:"application/javascript+module"}), "index.js");
checkRelease(process.env);
const version = await request("versions?bindings_inherit=strict",form);
if (await activeVersion() !== previous) throw Error("Staging changed during upload");
checkRelease(process.env);
const deployment = await request("deployments", {
  strategy: "percentage", versions: [{version_id:version.id,percentage:100}],
});
if (await activeVersion() !== version.id) throw Error("Staging deployment verification failed");
console.log("Staging deployed",deployment.id,version.id);
