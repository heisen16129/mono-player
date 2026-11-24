const backgroundKeys = {
  nebbia: ['behind', 'glass', 'rain', 'mist', 'busSpeed', 'neon', 'spot', 'spotX', 'rainHit', 'rainBig', 'bump', 'jellies', 'jellySize', 'bubbles', 'dew', 'dewSize', 'dewGlint', 'snow', 'snowSize', 'snowMelt'],
  fume: ['disableGeometricBackground', 'backgroundObjectOpacity'],
  diorama: ['backgroundParticleCircumference', 'backgroundParticleRadial'],
  hanabi: ['sky'], lumiere: ['fogDensity', 'frontBokeh'],
  sonnet: ['showBackgroundMg', 'showBackgroundDecor'],
};

export const imageControls = {
    tempera: [{ storageKey: 'temperaImages', group: '画布图片', label: '画布图片' }],
    monet: [{ storageKey: 'monetImages', group: '立绘', label: '立绘', single: true,
        source: { key: 'portraitSource', custom: 'custom', fallback: 'cover' } }],
    cappella: [
        { storageKey: 'cappellaImages', group: '群唱参数', label: '自定义头像', kind: 'avatar', previewSlots: 5, round: true,
          source: { key: 'avatarSource', custom: 'custom', fallback: 'cover' } },
        { storageKey: 'cappellaImages', group: '群唱参数', label: '自定义表情包', kind: 'emoji', previewSlots: 5,
          enabledBy: 'showEmoMessages', source: { key: 'emojiPackSource', custom: 'custom', fallback: 'builtin' } },
    ],
};

const assetOptions = { cover: '封面', builtin: '内置', color: '色块', custom: '自定义' };

const temperaGroups = [
    ['画布图片', 'layerImageDepth', 'layerImageFrequency'],
    ['渲染质量', 'textureResolution'],
    ['渲染', 'renderScale', 'antialias'],
    ['动态与调色', 'cameraIntensity', 'glyphMotion', 'glyphSettleStretch', 'depthOfField', 'depthPan', 'glyphDepth', 'colorMode'],
    ['后处理', 'postProcessEnabled', 'postProcessTextureCompression', 'postProcessGrain', 'postProcessContrast', 'postProcessRgbShift', 'postProcessVignette', 'postProcessLensDistortion'],
    ['歌词分镜', 'wholeLineLyrics'],
    ['显示内容', 'showBlocks', 'showDecor', 'showCornerMarks', 'textInversion', 'enableTransitions'],
];
export function groupFoliaAnimationFields(id, fields) {
    const mode = id.split('.').at(-1);
    const sources = imageControls[mode]?.map(control => control.source?.key);
    fields = fields.map(field => {
        if (sources?.includes(field.key)) return { ...field, type: 'radio',
            options: field.options?.map(option => ({ ...option,
                label: field.key === 'avatarSource' && option.value === 'builtin' ? '内置头像' : assetOptions[option.value],
            })) };
        return field;
    });
    const background = backgroundKeys[id.split('.').at(-1)] ?? [];
    fields = fields.map(field => background.includes(field.key) ? { ...field, placement: 'background' } : field);
    if (!id.startsWith('org.mono.folia-lyrics.'))
        return fields;
    const groups = id === 'org.mono.folia-lyrics.tempera'
        ? temperaGroups
        : [['渲染质量', 'textureResolution', 'renderQuality'], ['渲染', 'renderScale', 'antialias']];
    const byKey = new Map(fields.map(field => [field.key, field]));
    const ordered = groups.flatMap(([group, ...keys]) => keys.flatMap(key => {
        const field = byKey.get(key);
        if (!field)
            return [];
        byKey.delete(key);
        if (key === 'antialias') {
            const labels = { global: '跟随全局', on: '开', off: '关' };
            return [{ ...field, group, type: 'radio',
                    options: field.options?.map(option => ({ ...option, label: labels[option.value] ?? option.label })) }];
        }
        if (key === 'renderScale') {
            return [{ ...field, group,
                    options: field.options?.map(option => ({ ...option, label: option.value === 'global' ? '跟随全局' : `${option.value}×` })) }];
        }
        const visibleWhen = group === '后处理' && key !== 'postProcessEnabled'
            ? { key: 'postProcessEnabled', equals: true } : undefined;
        return [{ ...field, group, visibleWhen, ...(key === 'textureResolution' ? { step: .25 } : {}) }];
    }));
    const nebbiaLabels = { write: '书写', fade: '显现', breath: '呵气', fog: '起雾', fingers: '手指擦除' };
    return [...ordered, ...Array.from(byKey.values(), field => {
            if (id === 'org.mono.folia-lyrics.nebbia' && ['appear', 'fade'].includes(field.key)) {
                return { ...field, group: '动画参数', options: field.options?.map(option => ({
                        ...option, label: option.value.split(',').map(value => nebbiaLabels[value] ?? value).join('、'),
                    })) };
            }
            return { ...field, group: mode === 'cappella' && field.key === 'showEmoMessages' ? '群唱参数' : '动画参数' };
        })];
}
