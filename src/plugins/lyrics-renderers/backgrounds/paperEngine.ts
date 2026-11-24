import {ShaderMount,getShaderColorFromString,getShaderNoiseTexture,meshGradientFragmentShader,ditheringFragmentShader,imageDitheringFragmentShader,flutedGlassFragmentShader,paperTextureFragmentShader,halftoneDotsFragmentShader,lensDistortionFragmentShader,DitheringShapes,DitheringTypes,GlassGridShapes,GlassDistortionShapes,HalftoneDotsTypes,HalftoneDotsGrids,type ShaderMountUniforms} from '@paper-design/shaders';
import {getLensDistortionOverscan,getPaperTextureOverscan,NOMAND_LENS_SHAPE,NOMAND_PAPER_TEXTURE_SHAPE,resolveDaylightInversion,resolveHalftoneInversion} from './folia/nomandShaderAdjustments';
import {resolveLatentBroadbandEnergy,resolveLatentOnsetPulse,resolveLatentAudioSpeedTarget,resolveLatentShaderSpeed,resolveLatentShaderColors} from './folia/latentMath';
import type {LatentBackgroundTuning,NomandBackgroundTuning,Theme} from './folia/types';
import type { LyricsBackgroundSettings } from '../../../types/music';
export interface BackgroundEngine{dispose():void;pause(paused:boolean):void}
const color=(value:string)=>getShaderColorFromString(value);
const sizing={u_fit:2,u_scale:1,u_rotation:0,u_offsetX:0,u_offsetY:0,u_originX:.5,u_originY:.5,u_worldWidth:0,u_worldHeight:0};
function mount(node:HTMLElement,shader:string,uniforms:ShaderMountUniforms,speed=0,max=1920*1080){return new ShaderMount(node,shader,{...sizing,...uniforms},{alpha:true,antialias:false,depth:false,powerPreference:'low-power'},speed,0,1,max);}
function dispose(shader:ShaderMount){const gl=shader.canvasElement.getContext('webgl2');shader.dispose();gl?.getExtension('WEBGL_lose_context')?.loseContext();}
export async function noiseTexture(){const image=getShaderNoiseTexture();if(image&&!image.complete)await new Promise<void>((resolve,reject)=>{image.addEventListener('load',()=>resolve(),{once:true});image.addEventListener('error',()=>reject(Error('噪声纹理加载失败')),{once:true});});return image;}
export async function loadImage(url:string){const image=new Image();image.crossOrigin='anonymous';image.decoding='async';await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(Error('背景图片加载失败'));image.src=url;});return image;}

export function nomandEngine(node:HTMLElement,image:HTMLImageElement,t:NomandBackgroundTuning,theme:Theme,noise:HTMLImageElement|undefined,crop?:Pick<LyricsBackgroundSettings,'positionX'|'positionY'|'scale'>,live=false):BackgroundEngine & {updateFrame?: (frame: HTMLImageElement | HTMLVideoElement) => void}{
 const daylight=color(theme.backgroundColor).slice(0,3).reduce((sum,v)=>sum+v,0)>1.5;
 const base={u_image:image,u_colorBack:color(theme.backgroundColor),u_colorFront:color(theme.accentColor),u_colorHighlight:color(theme.primaryColor),u_noiseTexture:noise,u_grainMixer:0,u_grainOverlay:0};
 let shader=imageDitheringFragmentShader;
 let uniforms:ShaderMountUniforms={...base,u_type:DitheringTypes[t.ditheringType],u_pxSize:t.size,u_colorSteps:t.colorSteps,u_originalColors:t.originalColors,u_inverted:resolveDaylightInversion(t.inverted,t.originalColors,daylight)};
 if(t.effect==='fluted-glass'){shader=flutedGlassFragmentShader;uniforms={...base,u_colorShadow:color(theme.secondaryColor),u_shadows:.25,u_highlights:.1,u_size:t.flutedGlassSize,u_distortion:t.flutedGlassDistortion,u_blur:t.flutedGlassBlur,u_shape:GlassGridShapes.lines,u_distortionShape:GlassDistortionShapes.prism,u_edges:.25,u_angle:0,u_shift:0,u_stretch:0,u_marginLeft:0,u_marginRight:0,u_marginTop:0,u_marginBottom:0};}
 if(t.effect==='paper-texture'){shader=paperTextureFragmentShader;uniforms={...base,...Object.fromEntries(Object.entries(NOMAND_PAPER_TEXTURE_SHAPE).map(([k,v])=>[`u_${k}`,v])),u_contrast:t.paperTextureContrast,u_roughness:t.paperTextureRoughness,u_fiber:t.paperTextureFiber,u_fade:0,u_scale:getPaperTextureOverscan(t.paperTextureRoughness,t.paperTextureFiber)};}
 if(t.effect==='halftone-dots'){shader=halftoneDotsFragmentShader;uniforms={...base,u_size:t.halftoneDotsSize,u_radius:t.halftoneDotsRadius,u_contrast:t.halftoneDotsContrast,u_originalColors:t.halftoneDotsOriginalColors,u_inverted:resolveHalftoneInversion(t.halftoneDotsInverted,t.halftoneDotsOriginalColors,daylight),u_grid:HalftoneDotsGrids.hex,u_type:HalftoneDotsTypes.gooey,u_grainMixer:.12,u_grainOverlay:.06,u_grainSize:.5};}
 if(t.effect==='lens-distortion'){shader=lensDistortionFragmentShader;uniforms={u_image:image,...Object.fromEntries(Object.entries(NOMAND_LENS_SHAPE).map(([k,v])=>[`u_${k}`,v])),u_spread:t.lensDistortionSpread,u_dispersion:t.lensDistortionDispersion,u_lensBulge:t.lensDistortionBulge,u_scale:getLensDistortionOverscan(t.lensDistortionBulge,t.lensDistortionSpread),u_bias:1,u_angle:0,u_dispersionShift:0,u_dispersionColor:.6,u_noise:0,u_noiseFrequency:.25,u_noiseOffset:0,u_grainMixer:0,u_grainOverlay:0,u_imageX:0,u_imageY:0};}
 if (crop) {
  const x = crop.positionX / 100;
  const y = crop.positionY / 100;
  const zoom = Number(uniforms.u_scale ?? 1) * crop.scale;
  // Keep the selected image position fixed as the crop zooms in.
  Object.assign(uniforms, {
   u_originX: x,
   u_originY: y,
   u_offsetX: (.5 - x) * (zoom - 1),
   u_offsetY: (.5 - y) * (zoom - 1),
   u_scale: zoom,
  });
 }
 const instance=mount(node,shader,uniforms);
 if (live) {
  const gl = instance.canvasElement.getContext('webgl2');
  const program = gl?.getParameter(gl.CURRENT_PROGRAM) as WebGLProgram | null;
  const location = program && gl?.getUniformLocation(program, 'u_image');
  if (!gl || !program || !location) {
   dispose(instance);
   throw new Error('无法处理动态壁纸');
  }
  // ShaderMount accepts an image at startup. Reuse its texture for live frames.
  const textureUnit = gl.TEXTURE0 + Number(gl.getUniform(program, location));
  return { dispose: () => dispose(instance), pause: () => {}, updateFrame(frame) {
    const activeTexture = gl.getParameter(gl.ACTIVE_TEXTURE);
    gl.activeTexture(textureUnit);
    try {
     gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    } finally {
     gl.activeTexture(activeTexture);
    }
    instance.setFrame(0);
  } };
 }
 return {dispose:()=>dispose(instance),pause:()=>{}};
}
export function latentEngine(node:HTMLElement,t:LatentBackgroundTuning,theme:Theme,palette:string[],audio:()=>number[],initialPaused:boolean,staticMode:boolean):BackgroundEngine{
 const colors=resolveLatentShaderColors(palette,theme,t.colorSource);
 const layers:HTMLElement[]=[],mounts:ShaderMount[]=[];
 function layer(){const div=document.createElement('div');Object.assign(div.style,{position:'absolute',inset:'0',transformOrigin:'center'});node.appendChild(div);layers.push(div);return div;}
 let mesh:ShaderMount|undefined,dither:ShaderMount|undefined;
 try{
  if(t.displayMode!=='dithering'){mesh=mount(layer(),meshGradientFragmentShader,{u_fit:1,u_colors:colors.mesh.map(color),u_colorsCount:colors.mesh.length,u_distortion:t.meshDistortion,u_swirl:t.meshSwirl,u_grainMixer:0,u_grainOverlay:.01},staticMode?0:t.meshSpeed,1280*720);mounts.push(mesh);}
  if(t.displayMode!=='mesh'){const el=layer();if(mesh){el.style.mixBlendMode='soft-light';el.style.opacity=String(t.ditheringOpacity);}dither=mount(el,ditheringFragmentShader,{u_fit:0,u_scale:.6,u_colorBack:color(colors.ditheringBack),u_colorFront:color(colors.ditheringFront),u_shape:DitheringShapes.warp,u_type:DitheringTypes['4x4'],u_pxSize:t.ditheringSize},staticMode?0:t.ditheringSpeed,1280*720);mounts.push(dither);}
 }catch(error){mounts.forEach(dispose);layers.forEach(l=>l.remove());throw error;}
 let paused=initialPaused,frame=0,previous=0,pulse=0,smoothed=0,wasVisible=true;
 let lastFrame: number | undefined;
 let smoothPower = 0, smoothBass = 0, smoothMid = 0;
 function updateShader(shader: ShaderMount, speed: number, uniforms: ShaderMountUniforms) {
  shader.setSpeed(speed);
  // The pinned shader library can write uniforms without triggering a second draw.
  const writer = (shader as unknown as { setUniformValues?: ShaderMount['setUniforms'] }).setUniformValues;
  if (speed !== 0 && writer) writer.call(shader, uniforms);
  else shader.setUniforms(uniforms);
 }
 function render(now: number){
  frame=requestAnimationFrame(render);
  const visible=!document.hidden&&node.getClientRects().length>0;
  if(!visible){if(wasVisible)mounts.forEach(m=>m.setSpeed(0));wasVisible=false;lastFrame=undefined;return;}wasVisible=true;
  const elapsed = lastFrame === undefined ? 16.7 : Math.min(50, now - lastFrame);
  lastFrame = now;
  const follow = (value: number, target: number, timeMs: number) => value + (target - value) * (1 - Math.exp(-elapsed / timeMs));
  const levels=paused?[]:audio();const bands=Array.from({length:5},(_,i)=>{const slice=levels.slice(Math.floor(i*levels.length/5),Math.floor((i+1)*levels.length/5));return slice.length?slice.reduce((a,b)=>a+b,0)/slice.length*255:0;});
  const energy=resolveLatentBroadbandEnergy(bands[0],bands[1],bands[2],bands[3],bands[4]);pulse=resolveLatentOnsetPulse(energy,previous,pulse);previous=energy;
  const target=resolveLatentAudioSpeedTarget(energy,pulse,t.enhancedBeatResponse);
  smoothed = follow(smoothed, target, target > smoothed ? 70 : 160);
  smoothPower = follow(smoothPower, energy, 150);
  smoothBass = follow(smoothBass, bands[0] / 255, 180);
  smoothMid = follow(smoothMid, bands[2] / 255, 150);
  const speed=(base:number,response:number)=>staticMode?0:resolveLatentShaderSpeed(base,response,smoothed,paused);
  if (mesh) updateShader(mesh, speed(t.meshSpeed, t.meshAudioSpeed), {
   u_distortion: t.meshDistortion + smoothPower * .62,
   u_swirl: t.meshSwirl + smoothMid * .38,
  });
  if (dither) updateShader(dither, speed(t.ditheringSpeed, t.ditheringAudioSpeed), {
   u_pxSize: Math.max(.5, t.ditheringSize - smoothBass * t.ditheringSize * .34),
  });
 }
 if(!staticMode)frame=requestAnimationFrame(render);
 return {pause:value=>{paused=value;},dispose:()=>{cancelAnimationFrame(frame);mounts.forEach(dispose);layers.forEach(l=>l.remove());}};
}
