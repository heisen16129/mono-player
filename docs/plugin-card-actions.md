# Third-party plugin buttons

Use the same existing slot registry and address a slot by its actual name. A
list slot accepts an action button; a keyed slot groups buttons under their
owning plugin's key. Buttons do not replace a single or chain slot. A slot
that is not mounted yet is resolved when its existing declaration appears.
No additional flag is needed on the slot declaration.

The plugin's Node module imports `mono.plugin-actions-host-service` and
declares its own `<plugin-id>.ui-actions` service in `provides`. It exports the
handler with an input containing `interactionId` and a null result. This
reserved service cannot be imported through ordinary plugin RPC.

```js
const serviceId = "org.example.plugin.ui-actions";
ctx.provide(serviceId, {
  async openPage() {
    await pages.openPackage({ pageId: "page" });
    return null;
  },
});
ctx.remote.expose({
  namespace: serviceId, service: serviceId, version: "1.0.0",
  methods: { openPage: {
    input: { type: "object", properties: {
      interactionId: { type: "string", minLength: 36, maxLength: 36 },
    }, required: ["interactionId"], additionalProperties: false },
    output: { type: "null" },
  } },
});
const actions = await ctx.remote.$mount({
  namespace: "mono.plugin-actions-host-service", methods: ["registerAction"],
});
await actions.registerAction({
  slot: "plugins.card-actions",
  id: "open",
  label: "Open page",
  handler: { serviceId, method: "openPage" },
});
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
