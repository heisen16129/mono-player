# Third-party plugin buttons

Use the same existing slot registry and address a slot by its actual name. A
list slot accepts an action button; a keyed slot groups buttons under their
owning plugin's key. Buttons do not replace a single or chain slot. A slot
that is not mounted yet is resolved when its existing declaration appears.
No additional flag is needed on the slot declaration.

The plugin's Host JS module declares its dependency on
`mono.plugin-actions-host-service`, provides its own
`<plugin-id>.ui-actions` service, and includes the service contract in the
module's `remoteContract` JSON. The reserved service cannot be imported
through ordinary plugin RPC. Its handler receives a single-use
`interactionId` and declares a null result.

Use the Host JS Remote call interface to call
`mono.plugin-actions-host-service.registerAction` with:

```json
{
  "slot": "plugins.card-actions",
  "id": "open",
  "label": "Open page",
  "handler": {
    "serviceId": "org.example.plugin.ui-actions",
    "method": "openPage"
  }
}
```

The slot and method are independent. Other existing slots, such as
`player.actions` or `library.folder-actions`, use exactly the same registration.
On click, Mono invokes the registered method on the matching live package
revision and instance. It does not broadcast a click event.

The handler decides what to do. Opening a whole page still uses the plugin
manager's `openPackage({ pageId })`. Opening a dialog uses the independent
dialog service's `openPageDialog({ pageId, interactionId })`. Switching the
homepage uses `switchInterface({ slotId, interactionId })` on the independent
interface-switch service; register this action with
`purpose: "switch-interface"`. The interaction is single-use and bound to the
click and its plugin instance. Restoring the default homepage remains a host
action, shown for the currently selected package.
