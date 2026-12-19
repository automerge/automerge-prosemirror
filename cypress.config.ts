import { defineConfig } from "cypress"
import react from "@vitejs/plugin-react"
import wasm from "vite-plugin-wasm"

export default defineConfig({
  component: {
    excludeSpecPattern: ["dist"],
    devServer: {
      framework: "react",
      bundler: "vite",
      viteConfig: {
        plugins: [wasm(), react()],

        worker: {
          format: "es",
          plugins: () => [wasm()],
        },

        optimizeDeps: {
          // This is necessary because otherwise `vite dev` includes two separate
          // versions of the JS wrapper. This causes problems because the JS
          // wrapper has a module level variable to track JS side heap
          // allocations, and initializing this twice causes horrible breakage
          exclude: [
            "@automerge/prosemirror",
            "@automerge/automerge",
            "@automerge/subduction",
            "@syntect/wasm",
          ],
        },

        server: {
          fs: {
            strict: false,
          },
        },
      },
    },
  },
})
