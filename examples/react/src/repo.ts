import { Repo } from "@automerge/automerge-repo"
import { SubductionBackend } from "@automerge/automerge-repo-subduction"
import { WebSocketNetworkAdapter } from "@automerge/automerge-repo-subduction-network-websocket"
import { IndexedDBStorageAdapter } from "@automerge/automerge-repo-subduction-storage-indexeddb"
import { createRepoHooks } from "@automerge/automerge-repo-react-hooks"

export const repo = new Repo({
  backend: new SubductionBackend({
    network: [
      new WebSocketNetworkAdapter("wss://subduction.sync.inkandswitch.com"),
    ],
    storage: new IndexedDBStorageAdapter({ database: "automerge" }),
  }),
})

export const { RepoProvider, useRepo, useDocHandle, useDocument } =
  createRepoHooks(repo)
