import { defineConfig, loadEnv, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import tailwindcss from "@tailwindcss/vite";

function logoAssetPlugin(): Plugin {
  const logoPath = resolve(process.cwd(), "src", "assets", "logo.png");

  return {
    name: "logo-public-asset",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?")[0] !== "/logo.png") return next();
        if (request.method !== "GET" && request.method !== "HEAD") return next();
        response.setHeader("Content-Type", "image/png");
        response.setHeader("Cache-Control", "public, max-age=3600");
        response.end(request.method === "HEAD" ? undefined : readFileSync(logoPath));
      });
    },
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "logo.png",
        source: readFileSync(logoPath),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    define: {
      "import.meta.env.VITE_DOMAIN_USER": JSON.stringify(
        env.VITE_DOMAIN_USER || env.DOMAIN_USER || env.VITE_KINDE_DOMAIN || "",
      ),
      "import.meta.env.VITE_AUTH_USER": JSON.stringify(
        env.VITE_AUTH_USER || env.AUTH_USER || env.VITE_KINDE_CLIENT_ID || "",
      ),
      "import.meta.env.VITE_ORG_CODE": JSON.stringify(
        env.VITE_ORG_CODE || env.CODE_ORG || env.ORG_CODE || env.VITE_KINDE_ORG_CODE || "",
      ),
      "import.meta.env.VITE_AUTH_CONNECTION_ID": JSON.stringify(
        env.VITE_AUTH_CONNECTION_ID || env.AUTH_CONNECTION_ID || env.VITE_KINDE_CONNECTION_ID || "",
      ),
    },
    build: {
      rollupOptions: {
        onwarn(warning, defaultHandler) {
          if (
            warning.code === "UNUSED_EXTERNAL_IMPORT" &&
            warning.message.includes("@tanstack/router-core")
          )
            return;
          defaultHandler(warning);
        },
        output: {
          manualChunks(id) {
            if (
              id.includes("/node_modules/react/") ||
              id.includes("/node_modules/react-dom/") ||
              id.includes("/node_modules/scheduler/")
            )
              return "react-vendor";
            if (id.includes("/node_modules/@tanstack/")) return "tanstack-vendor";
            if (id.includes("/node_modules/@radix-ui/")) return "radix-vendor";
            if (id.includes("/node_modules/recharts/") || id.includes("/node_modules/d3-"))
              return "charts-vendor";
            if (id.includes("/node_modules/lucide-react/")) return "icons";
            if (id.includes("/node_modules/date-fns/")) return "date-utils";
            if (id.includes("/node_modules/@kinde-oss/kinde-auth-react/")) return "authentication";
          },
        },
      },
    },
    plugins: [logoAssetPlugin(), tanstackStart(), react(), tsconfigPaths(), tailwindcss()],
  };
});
