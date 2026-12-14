import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./apps/worker/index.js" with { type: "cf-worker" };

export default defineConfig({
  accountId: "3f936d5e498e806fb6f514c7436dd091",
  worker: {
    name: "jswb3-staging",
    compatibilityDate: "2026-12-10",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    env: {
      DB: bindings.d1({ id: "74069c96-e73b-4f8d-b4d5-29aed62a6c99" }),
    },
    triggers: [{ type: "scheduled", schedule: "*/5 * * * *" }],
    workersDev: true,
    previewUrls: false,
    observability: { enabled: true },
  },
});
