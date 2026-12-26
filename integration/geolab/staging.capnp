using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "manual", worker = (
      modules = [
        (name = "workerd-entry.mjs", esModule = embed "workerd-entry.mjs"),
        (name = "worker.mjs", esModule = embed "worker.mjs"),
        (name = "cases.json", text = embed "cases.json")
      ],
      compatibilityDate = "2026-01-01",
      compatibilityFlags = ["nodejs_compat"],
      globalOutbound = "offline"
    )),
    (name = "offline", network = (allow = []))
  ]
);
