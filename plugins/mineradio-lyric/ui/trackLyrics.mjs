export function trackLyricsInput(track) {
  for (const bundle of [track?.associatedLyrics, track?.lyrics]) {
    const variants = Array.isArray(bundle?.lyrics) ? bundle.lyrics.filter(item =>
      typeof item?.format === 'string' && item.format.trim()
      && typeof item.content === 'string' && item.content.trim()) : [];
    const selected = variants.find(item => item.format === bundle.defaultFormat) ?? variants[0];
    if (selected) return { content: selected.content, format: selected.format };
  }
  return null;
}

export async function readNewTrackLyrics(track, lookup, parse, isCurrent) {
  const input = trackLyricsInput(track) ?? await lookup();
  if (!isCurrent() || input === undefined) return undefined;
  if (input === null) return [];
  const document = await parse(input);
  return isCurrent() && Array.isArray(document?.lines) ? document.lines : undefined;
}

// Only a completed request for this track can establish that it has no lyrics.
export function mergeTrackSnapshot(snapshot, transition, displayed, sameSource) {
  const matches = snapshot.source ? sameSource(snapshot.source, transition.source)
    : !!snapshot.title && snapshot.title === transition.title;
  if (!matches || (transition.awaitingHost && snapshot.title !== transition.title)) {
    // The lyrics page may publish the previous track while the new track is being committed.
    if (transition.awaitingHost) return null;
    return { snapshot, transition: undefined };
  }
  if (snapshot.lines.length) {
    return { snapshot, transition: undefined };
  }
  const fallbackLines = transition.directLines
    ?? (snapshot.lyricsPending && sameSource(displayed?.source, transition.source) ? displayed.lines : undefined);
  return {
    snapshot: { ...snapshot, source: snapshot.source ?? transition.source, lines: fallbackLines ?? snapshot.lines },
    transition: { ...transition, awaitingHost: false },
  };
}

export function stageFallbackTitle(snapshot, checkedSource) {
  return checkedSource && snapshot.source === checkedSource && !snapshot.lines.length
    ? String(snapshot.title ?? '').trim() : '';
}
