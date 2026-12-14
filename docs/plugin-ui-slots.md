# Third-party UI slots

An enabled package may declare `modules[].uiSlots` in its manifest. For example:

```json
{
  "id": "display-options",
  "slot": "settings.lyrics.style.tab",
  "kind": "keyed",
  "label": "Display options",
  "view": "config",
  "order": 45,
  "fields": ["showDetails"]
}
```

The example requires a `showDetails` entry in the package's configuration schema
and an authorized `config.read` grant. Editing requires `config.write`.

- `label` renders plain text.
- `config` renders fields from the package schema and uses package configuration storage.
- `page` mounts the package's isolated page. The package must have one isolated web module.

The adapter uses Mono's existing list, keyed, single and chain registration.
List contributions receive a package-qualified ID. Keyed entries receive a
package-qualified key and are visible when the slot's consumer selects that key.
The lyrics settings catalog also registers keyed contributions as selectable tabs.
Single and chain contributions have lower default priority than built-in entries.
Contributions are removed when the package is disabled, uninstalled or replaced.
Host slot props are not passed to the isolated page by this adapter.

`startup.page` accepts a `single` contribution with `view: "page"` from
one isolated page module. Built-in `mono.startup-ui` and installed startup
plugins use the same page registry, sandbox and host connection. The selected
installed contribution is used if enabled and loadable. Otherwise Mono uses
its bundled contribution. The host draws a minimal
loading mark until the chosen page requests `startup.snapshot`. The response
contains `stage` and `ready`. After the
shell is ready, Mono allows 1.2 seconds for package lookup and 3 seconds
for a selected page to connect. A displayed animation stays visible for
at least 0.9 seconds.
An interactive page can pass `{ "interactive": true }` with its first
`startup.snapshot` request. If the response also has `interactive: true`,
the page can receive input. Send `startup.complete` when it is done.
While the main window has focus, Mono forwards Enter as a
`mono.startup.confirm` message with `apiVersion` over the page port.
Esc skips the animation.

An interactive page can opt into a translucent exit by making one additional
`startup.snapshot` request with `{ "exit": true }` before calling
`startup.complete`. When the main UI is ready, the response includes
`reveal: true` and Mono removes only the host backing, keeping the iframe above
the live UI. The package runs its own exit and calls `startup.complete` when
finished. Without `reveal: true` (older hosts, reduced motion or a shell that
isn't ready), keep the final frame and complete normally. Mono times out a
granted exit after 1.5 seconds.

The Appearance page owns a list slot `appearance.tabs` and a keyed panel
slot `appearance.tab`. The theme and startup-style plugins contribute a tab
and its panel independently. The active panel is mounted only while selected.
Startup style preference is stored separately from the theme. An explicit
enabled style is used on next launch. With no selection (including an older
automatic preference), or if the selected style is unavailable, Mono falls back
to the bundled page.
Startup packages may include a static `startup-preview.webp` at the archive root
(up to 800x600 pixels, 256 KiB). The style picker loads it only while the tab
is open. Packages without a valid preview show a placeholder.

The Plugins page keeps the Installed tab first and owns the list slot
`plugins.tabs` and the keyed panel slot `plugins.tab`. Trusted frontend
plugins can use `registerPluginPageTab` to contribute an ordered tab and a
panel under the same unique ID. Panels mount only while selected; removing a
contribution returns to Installed. The experimental marketplace is a local
preview and declares no marketplace network or install permissions.
Optional built-in plugins can contribute their own keyed control to
`plugins.card-control`. A control manages only the contributing feature;
package authorization and core built-in lifecycle rules are unchanged.

Registration coverage and UI integration are separate. Slot consumers that
select hard-coded keys or expect specialized component interfaces need a
documented adapter before a package contribution can appear or interact there.
Folia subtitle settings use the per-style plugin configuration and its declared defaults.

A lyrics renderer can scope a contribution to its registered styles with
`rendererIds`. Folia uses a scoped config contribution for its subtitle tab,
and a list contribution with `view: "default-background"` in
`settings.lyrics.background.types.rows` for styles with a built-in background.
Set `configKey` to the private boolean field declared in `privateFields` for each listed style. One default-background contribution can bind each style. The optional rendererThumbnails map provides base64 JPEGs keyed by renderer ID. Every key must be listed in rendererIds. The host limits each image to 24,000 encoded characters and each contribution to 200,000 encoded characters total.

An isolated page module can contribute a `page-dialog` action with a label and
an optional `speaker` or `plug` icon. Setting `requiresBackground: true` shows the
action only while the same package revision has a running host-owned background
instance. Miot uses this contribution in `player.controls.extra`.

A module may declare `privateServices` as a map from its exported service ID to
a list of consumer module IDs in the same package. Each consumer must declare
the service dependency. Mono checks the authenticated package, revision and module
during calls. A package service required by its own isolated page must declare
this scope before it can be called.

### Lyrics animation image controls

Declare `modules[].lyricsStyles[].imageControls` to render image controls directly in the
lyrics animation tab. Each control declares a `group`, `label`, and `storageKey` that
references a string field in the package configuration schema. Initialize this field to
`"[]"`. Controls can share that field by declaring distinct `kind` values.

`single` replaces the current image for the control. `previewSlots` adds numbered slots,
and `round` rounds the previews. `source` binds an existing choice field using
`{ key, custom, fallback }`. `enabledBy` binds a boolean in the same group and displays
the control after that toggle while it is enabled.

Image operations use the renderer module's authorized `mono.file-storage-host-service`
service. Preview requires `services.call`, `config.read`, and `storage.files.read`.
Edits also require `config.write`, `storage.files.write`, and `storage.files.delete`.

### Lyrics style layout and field dependencies

A declared lyrics style can set `edgeToEdge` for full-stage playback,
`fillPreview` for a full-height settings preview, and `expandedSettings` for
non-collapsible setting groups. Set `subtitleTracks` to include matched translation
and romanization in its playback snapshot. A field can declare
`visibleWhen: { key, equals }` to match another field in the same style.
Use a boolean for a switch or a declared option value for a select or radio field.

### Isolated page loopback connections

An isolated web module can declare `loopbackConnection: { serviceId, port }`.
The service must be a required dependency exported by a private Node module in
the same package, with the page listed in its consumer scope. Declare
`runtime.page.loopback` and `services.call` and obtain the user's permission.
For an authorized page, Mono permits HTTP and WebSocket connections to the
single declared port on `127.0.0.1`. The plugin's service authenticates its
requests.

### Host JS source contracts

A Host JS module declares each exported service in both `provides` and
`sourceContracts`. Supported contracts are `music` at `3.0.0` and
`lyrics`, `lyrics-companion`, or `covers` at `1.0.0`.
Companion lyrics services provide resolution without search. The host
registers eligible packages from the installed catalog using their current
authorized revisions and validates the service versions against the contracts.

A lyrics renderer module may declare `lyricsPresentation`. Use `edgeToEdge`
for a full-stage layout, `coverThumbnail` to show the current song cover in
the standard thumbnail, and `thumbnailAccent` for a six-digit hex accent
color. `animationFields` lists the configuration fields shown in the animation
tab in display order.
