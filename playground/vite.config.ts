import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import wasm from "vite-plugin-wasm"

let base = "/"
if (process.env.GITHUB_PAGES) {
  base = "/automerge-prosemirror/"
}

// https://vitejs.dev/config/
export default defineConfig({
  base,
  build: { target: "esnext" },
  plugins: [wasm(), react()],
  worker: {
    format: "es",
    plugins: () => [wasm()],
  },
  optimizeDeps: {
    exclude: ["@automerge/automerge", "@automerge/subduction"],
  },
})
