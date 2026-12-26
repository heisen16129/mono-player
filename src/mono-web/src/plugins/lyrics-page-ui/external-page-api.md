# Lyrics page API for window replacements

The active home page can register its lyrics transitions through its existing
page connection, with the `playback.control` grant:

```js
await client.request('page.lyrics.transition.register', {
  open: { kind: 'home-fade', durationMs: 250 },
  close: { kind: 'home-fade', durationMs: 250 },
});
```

Both directions are optional; supply at least one. An omitted direction uses
the native animation. Register once per connection, not on each click. Mono
applies the registered pair to a lyrics session regardless of the opening
entry point, and releases the registration when that home is disconnected.

`home-fade` fades the external home above the stationary lyrics surface.
Mono keeps ownership of content, stacking and input. The duration is an
integer from 0 to 600 ms; for reduced motion Mono skips the registered fade.
The method does not accept CSS, scripts, or custom drawing callbacks.

- `page.lyrics.available({})` checks whether full lyrics can be opened.
- `page.lyrics.open({})` opens the native lyrics page. Set `showLyrics: false`
  to reveal only the lyrics backdrop; the foreground stays closed.
- `page.lyrics.background.close({})` releases this window's backdrop request
  without closing the full lyrics page.
