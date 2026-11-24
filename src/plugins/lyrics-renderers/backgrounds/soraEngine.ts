import {VERTEX_SHADER,FRAGMENT_SHADER} from './folia/soraShaders';
import {parseColorChannels} from './folia/colorMix';
import type {Theme} from './folia/types';
import type {BackgroundEngine} from './paperEngine';
export function soraEngine(canvas:HTMLCanvasElement,theme:Theme,initialPaused:boolean):BackgroundEngine{
 const gl=canvas.getContext('webgl',{alpha:false,depth:false,antialias:false});if(!gl)throw Error('该设备无法创建星空背景的 WebGL 上下文');
 const shaders:WebGLShader[]=[];let program:WebGLProgram|null=null,buffer:WebGLBuffer|null=null;
 function compile(type:number,source:string){const shader=gl!.createShader(type)!;shaders.push(shader);gl!.shaderSource(shader,source);gl!.compileShader(shader);if(!gl!.getShaderParameter(shader,gl!.COMPILE_STATUS))throw Error(gl!.getShaderInfoLog(shader)||'星空着色器编译失败');return shader;}
 function release(){if(buffer)gl!.deleteBuffer(buffer);if(program)gl!.deleteProgram(program);shaders.forEach(s=>gl!.deleteShader(s));}
 try{program=gl.createProgram()!;gl.attachShader(program,compile(gl.VERTEX_SHADER,VERTEX_SHADER));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,FRAGMENT_SHADER));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('星空着色器链接失败');buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from({length:150},(_,i)=>i),gl.STATIC_DRAW);gl.useProgram(program);const index=gl.getAttribLocation(program,'a_index');gl.enableVertexAttribArray(index);gl.vertexAttribPointer(index,1,gl.FLOAT,false,0,0);}catch(error){release();throw error;}
 const rgb=(value:string)=>{const c=parseColorChannels(value)??{r:0,g:0,b:0};return [c.r/255,c.g/255,c.b/255];};
 const location=(name:string)=>gl.getUniformLocation(program!,name);
 let paused=initialPaused,frame=0,time=0,last:number|undefined;
 function render(now:number){frame=0;const visible=!document.hidden&&canvas.getClientRects().length>0;if(!visible){last=undefined;return;}if(!paused&&last!==undefined)time+=Math.min(.1,(now-last)/1000);last=paused?undefined:now;const rect=canvas.getBoundingClientRect();const width=Math.max(1,Math.round(rect.width)),height=Math.max(1,Math.round(rect.height));if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;gl!.viewport(0,0,canvas.width,canvas.height);const bg=rgb(theme.backgroundColor);gl!.clearColor(bg[0],bg[1],bg[2],1);gl!.clear(gl!.COLOR_BUFFER_BIT);gl!.useProgram(program);gl!.enable(gl!.BLEND);gl!.blendFunc(gl!.ONE,gl!.ONE_MINUS_SRC_ALPHA);gl!.uniform2f(location('u_resolution'),canvas.width,canvas.height);gl!.uniform1f(location('u_time'),time);gl!.uniform3fv(location('u_particle_color'),rgb(theme.primaryColor));gl!.uniform3fv(location('u_particle_accent_color'),rgb(theme.accentColor));gl!.drawArrays(gl!.POINTS,0,150);if(!paused)invalidate();}
 function invalidate(){if(!frame)frame=requestAnimationFrame(render);}
 const resize=new ResizeObserver(invalidate);resize.observe(canvas);const visibility=()=>invalidate();document.addEventListener('visibilitychange',visibility);const intersection=new IntersectionObserver(invalidate);intersection.observe(canvas);invalidate();
 return {pause:value=>{paused=value;invalidate();},dispose:()=>{cancelAnimationFrame(frame);resize.disconnect();intersection.disconnect();document.removeEventListener('visibilitychange',visibility);release();gl.getExtension('WEBGL_lose_context')?.loseContext();}};
}
