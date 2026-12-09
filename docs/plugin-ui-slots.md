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
