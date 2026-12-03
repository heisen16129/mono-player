// Keep AMLL's glyph masks and animations; customize only their colors and alpha.
export function patchWordColors(source) {
  const signature = 'bright = "rgba(0,0,0,var(--bright-mask-alpha, 1.0))", dark = "rgba(0,0,0,var(--dark-mask-alpha, 1.0))"';
  if (!source.includes(signature)) throw Error('AMLL word color adapter does not match the pinned engine');
  let result = source.replace(signature, 'bright = "rgba(0,0,0,1)", dark = "rgba(0,0,0,1)"');
  result = result.replaceAll('else targetOpacity = isNonDynamic ? .2 : 1;', 'else targetOpacity = 1;')
    .replaceAll('else if (hasBuffered) targetOpacity = .85;', 'else if (hasBuffered) targetOpacity = 1;');
  const mainLine = 'main.setAttribute("class", lyric_player_module_default.lyricMainLine);';
  if (!result.includes(mainLine)) throw Error('AMLL line mode adapter does not match the pinned engine');
  result = result.replace(mainLine, `${mainLine}
    if (this.lyricLine.words.length === 1) main.classList.add('mono-line-whole');`);
  const update = 'update(delta = 0) {\n\t\tif (!this.lyricPlayer.getEnableSpring()) return;';
  const lineClass = result.indexOf('var LyricLineEl = class');
  const updateIndex = result.indexOf(update, lineClass);
  if (lineClass < 0 || updateIndex < lineClass) throw Error('AMLL lyric line adapter does not match the pinned engine');
  result = result.slice(0, updateIndex) + result.slice(updateIndex).replace(update, `update(delta = 0) {
    const time = this.lyricPlayer.getCurrentTime();
    const active = this.element.classList.contains(lyric_player_module_default.active);
    for (const word of this.splittedWords) {
      const progress = active ? (this.lyricLine.words.length === 1 ? 1 :
        Math.max(0, Math.min(1, (time - word.startTime) / Math.max(1, word.endTime - word.startTime)))) : 0;
      const color = progress <= 0 ? 'var(--mono-word-dark)' : progress >= 1 ? 'var(--highlight, white)' :
        'color-mix(in srgb, var(--highlight, white) ' + (Math.round(progress * 1000) / 10) + '%, var(--mono-word-dark))';
      if (word.monoColor !== color) { word.mainElement.style.color = color; word.monoColor = color; }
    }
    if (!this.lyricPlayer.getEnableSpring()) return;`);
  return result;
}
