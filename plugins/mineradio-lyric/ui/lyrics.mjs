export function toLyrics(lines) {
  const timed = lines.filter(line => line.time !== null && Number.isFinite(line.time) && line.text.trim())
    .sort((a, b) => a.time - b.time);
  const mapped = timed.map((line, index) => {
    let offset = 0;
    const words = line.words?.filter(word => word.text.length).map(word => {
      const start = offset;
      offset += Array.from(word.text).length;
      return { text: word.text, t: word.time, d: Math.max(.06, word.duration ?? .12), c0: start, c1: offset };
    });
    return {
      t: line.time,
      text: line.text,
      duration: Math.max(.08, (timed[index + 1]?.time ?? line.time + 6) - line.time),
      words: words?.length ? words : undefined,
      charCount: Array.from(line.text).length,
      source: words?.length ? 'mono-word' : 'mono-line',
    };
  });
  const karaoke = mapped.some(line => line.words);
  return { lines: mapped, karaoke, timingSource: karaoke ? 'mono-word' : mapped.length ? 'mono-line' : 'none' };
}
