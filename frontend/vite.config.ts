import tailwind from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "CHURNLENS_");
  const backend = `http://127.0.0.1:${env.CHURNLENS_PORT ?? "8000"}`;
  return {
    plugins: [tailwind()],
    server: {
      host: "127.0.0.1",
      port: Number(env.CHURNLENS_FRONTEND_PORT ?? "5173"),
      strictPort: true,
      proxy: { "/api": backend, "/docs": backend, "/openapi.json": backend },
    },
  };
});
