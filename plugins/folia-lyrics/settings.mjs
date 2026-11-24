import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';

export async function loadTunings(src, root) {
  const visualizers = join(src, 'components/visualizer');
  const result = {};
  for (const dir of await readdir(visualizers, { withFileTypes: true })) {
    if (!dir.isDirectory() || !(await readdir(join(visualizers, dir.name))).includes('tuning.ts')) continue;
    const built = await build({
      entryPoints: [join(visualizers, dir.name, 'tuning.ts')],
      bundle: true, write: false, platform: 'node', format: 'cjs',
      nodePaths: [join(root, 'node_modules')],
      alias: { '@': src },
      plugins: [{
        name: 'tuning-metadata',
        setup(context) {
          context.onResolve({ filter: /(?:i18n\/config|customPacks|portraitUpload)$/ }, args => ({
            path: args.path, namespace: 'unused-tuning-ui',
          }));
          context.onLoad({ filter: /.*/, namespace: 'unused-tuning-ui' }, () => ({
            contents: 'export default {t: key => key}; export const cappellaPackActions = () => ({}); export const monetPortraitActions = () => ({});',
          }));
        },
      }],
    });
    const module = { exports: {} };
    new Function('module', 'exports', 'require', built.outputFiles[0].text)(
      module, module.exports, createRequire(join(root, 'package.json')),
    );
    result[dir.name] = module.exports.default;
  }
  return result;
}

const qualityFields = {
  renderScale: { type: 'string', title: '歌词画布分辨率', enum: ['global', '0.5', '0.75', '1', '1.5', '2'], default: 'global' },
  antialias: { type: 'string', title: '歌词画布抗锯齿', enum: ['global', 'on', 'off'], default: 'global' },
};

const titles = {
  enableWordRotation: '文字旋转', useLegacyLayout: '旧版排版', avoidOverlap: '避免文字重叠',
  particleGlowEnabled: '粒子辉光', backgroundParticleCircumference: '背景粒子周向范围',
  backgroundParticleRadial: '背景粒子径向范围', glowEnabled: '辉光', glowIntensity: '辉光强度',
  soulEnabled: '灵魂残影', soulIntensity: '残影强度', soulActiveEnabled: '当前歌词残影',
  gradientEnabled: '渐变', gradientIntensity: '渐变强度', keywordColoringEnabled: '关键词着色',
  disableGeometricBackground: '关闭几何背景', camera: '镜头', motion: '运动',
  motionSpeed: '运动速度', showGuideLines: '显示引导线', useSemanticLayout: '语义排版',
  tiltStyleProbability: '倾斜样式概率',
};

export function animationFields(tuning, labels, overrides = {}) {
  if (!tuning) return {};
  const fields = {};
  const titleFor = key => {
    const name = tuning.mode + key[0].toUpperCase() + key.slice(1);
    return labels.match(new RegExp(`"${name}"\\s*:\\s*"([^"]+)"`))?.[1]
      ?? titles[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2');
  };
  for (const [key, schema] of Object.entries(tuning.modKeys ?? {})) {
    const value = tuning.defaults[key];
    const title = titleFor(key);
    if (schema.type === 'number' && typeof value === 'number') {
      fields[key] = { type: 'number', title, minimum: schema.min, maximum: schema.max, default: value };
    } else if (schema.type === 'boolean' && typeof value === 'boolean') {
      fields[key] = { type: 'boolean', title, default: value };
    } else if (schema.type === 'choice' && schema.options.includes(value)) {
      fields[key] = { type: 'string', title, enum: schema.options, default: value };
    }
  }
  if ('render' in tuning.defaults) Object.assign(fields, qualityFields);
  if (tuning.mode === 'diorama') {
    const geometryTitles = { enabled: '点云几何', mode: '几何形态', strands: '点云立方体',
      blobs: '点云圆柱体', ribbons: '三角晶体', rings: '点云圆环' };
    for (const [key, title] of Object.entries(geometryTitles)) {
      const value = tuning.defaults.geometryVisibility[key];
      fields['geometry_' + key] = key === 'mode'
        ? { type: 'string', title, enum: ['clouds', 'corridor'], default: value }
        : { type: 'boolean', title, default: value };
    }
  }
  if (tuning.mode === 'machi') {
    const quality = tuning.defaults.quality;
    const choices = {
      renderScale: ['画布分辨率', 'global', '1', '0.75', '0.5'],
      antialias: ['画布抗锯齿', 'global', 'off', 'fxaa', 'smaa', 'ssaa'],
      shadows: ['阴影', 'off', 'low', 'high'],
      reflections: ['倒影', 'off', 'low', 'high'],
    };
    for (const [key, [title, ...values]] of Object.entries(choices)) {
      fields['quality_' + key] = { type: 'string', title, enum: values, default: String(quality[key]) };
    }
    fields.quality_glow = { type: 'boolean', title: '辉光', default: quality.glow };
    fields.quality_adaptive = { type: 'boolean', title: '自动降低画质', default: quality.adaptive };
    fields.machiViews = { type: 'string', title: '各场景自定义机位', default: '{}', maxLength: 2048, secret: true };
  }
  if (tuning.mode === 'nebbia') {
    fields.appear = {
      type: 'string', title: '歌词显现方式', default: tuning.defaults.appear.join(','),
      enum: ['write', 'fade', 'breath', 'write,fade', 'write,breath', 'fade,breath', 'write,fade,breath'],
    };
    fields.fade = {
      type: 'string', title: '歌词消失方式', default: tuning.defaults.fade.join(','),
      maxLength: 256, secret: true,
    };
  }
  if (tuning.mode === 'tempera') {
    fields.postProcessTextureCompression = {
      type: 'boolean', title: '纹理压缩', default: tuning.defaults.postProcessTextureCompression,
    };
  }
  if (tuning.mode === 'hanabi' || tuning.mode === 'lumiere') {
    fields.renderQuality = { type: 'string', title: '渲染质量', enum: ['full', 'balanced', 'low'], default: tuning.defaults.renderQuality };
  }
  if (typeof tuning.defaults.textureResolution === 'number') {
    fields.textureResolution = { type: 'number', title: '纹理分辨率', minimum: 0.5, maximum: 4, default: tuning.defaults.textureResolution };
  }
  return { ...fields, ...overrides };
}
