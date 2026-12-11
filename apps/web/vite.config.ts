import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Интерфейс на порту 3056 ходит в API (порт API_PORT, по умолчанию 3055). Ядро Python (8001) вызывает только API.
// process доступен при запуске Vite (Node); тип объявлен вручную, чтобы не тянуть @types/node.
declare const process: { env: Record<string, string | undefined> };
const apiPort = process.env.API_PORT ?? "3055";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3056,
    strictPort: true,
    proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
});
