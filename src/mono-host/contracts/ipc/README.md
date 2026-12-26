# Mono IPC Protocol

The standalone `mono-ipc-protocol` Rust library is shared by Mono Host, Desktop and CLI.
It contains only Remote request/response envelopes, Desktop duplex frames, and
Windows Named Pipe identity, framing and transport primitives.

The `server` feature exposes the named-pipe listener for Mono Host.
The `client` feature exposes pipe connection for Desktop and CLI.
Neither endpoint feature is enabled by default; the shared library tests both roles.

It does not link the Mono Host, CLI parser, Tauri, SQLite, playback or QuickJS.
Building the Host or Desktop does not compile the CLI executable/crate.
The Web application uses the existing HTTP/WebSocket transport instead.

Shared errors are defined by the typed `ErrorCode` and `RemoteError` in
`src/error.rs`. `error-codes.json` is the language-neutral numeric mapping
consumed by Vue/Cordis; tests require it to match every Rust enum value. Native
clients serialize the same canonical names without converting arbitrary strings.

Without either endpoint feature, the crate contains only the portable wire
models. The standalone plugin packager uses this mode and does not compile
Tokio or Named Pipe transport dependencies.
