import { isValidAutomergeUrl } from "@automerge/automerge-repo"
import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App.tsx"
import { repo, RepoProvider } from "./repo.ts"
import "./index.css"

const rootDocUrl = `${document.location.hash.substring(1)}`
let handle
if (isValidAutomergeUrl(rootDocUrl)) {
  handle = await repo.find(rootDocUrl)
} else {
  handle = await repo.create({ text: "hello world" })
}
const docUrl = (document.location.hash = handle.url)
// @ts-expect-error -- we put the handle and the repo on window so you can experiment with them from the dev tools
window.handle = handle // we'll use this later for experimentation
// @ts-expect-error -- we put the handle and the repo on window so you can experiment with them from the dev tools
window.repo = repo

// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RepoProvider value={repo}>
      <App docUrl={docUrl} />
    </RepoProvider>
  </React.StrictMode>,
)
