// The Web primitives used by the HTTP worker adapter. No Node runtime is involved.
(() => {
  globalThis.queueMicrotask ??= callback => { void Promise.resolve().then(callback); };
  const bytesOf = value => value instanceof Uint8Array ? value
    : value instanceof ArrayBuffer ? new Uint8Array(value)
    : ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new TextEncoder().encode(String(value));
  class TextEncoder {
    encode(value = '') {
      const hex = monoEncodeUtf8Hex(String(value));
      const data = new Uint8Array(hex.length / 2);
      for (let i = 0; i < data.length; i++) data[i] = parseInt(hex.slice(i*2, i*2+2),16);
      return data;
    }
  }
  class TextDecoder {
    constructor(label = 'utf-8', options = {}) {
      if (!/^utf-?8$/i.test(label)) throw new RangeError('Only UTF-8 is supported');
      this.fatal = !!options.fatal;
      this.pending = new Uint8Array();
    }
    decode(value = new Uint8Array(), { stream = false } = {}) {
      const next = bytesOf(value);
      const data = new Uint8Array(this.pending.length + next.length);
      data.set(this.pending); data.set(next, this.pending.length);
      this.pending = new Uint8Array();
      let text = '';
      const invalid = () => { if (this.fatal) throw new TypeError('Invalid UTF-8'); text += '\ufffd'; };
      for (let i = 0; i < data.length;) {
        const first = data[i];
        if (first < 128) { text += String.fromCharCode(first); i++; continue; }
        const count = first >= 0xc2 && first <= 0xdf ? 2 : first >= 0xe0 && first <= 0xef ? 3 : first >= 0xf0 && first <= 0xf4 ? 4 : 0;
        if (!count) { invalid(); i++; continue; }
        if (i+count > data.length) {
          if (stream) this.pending = data.slice(i);
          else invalid();
          break;
        }
        let point = first & (127 >> count), valid = true;
        for (let j=1; j<count; j++) {
          const b=data[i+j];
          if ((b&0xc0)!==0x80) { valid=false; break; }
          point=(point<<6)|(b&63);
        }
        if (!valid || point < (count===2?128:count===3?2048:65536) || (point>=0xd800 && point<=0xdfff) || point>0x10ffff) {
          invalid(); i++; continue;
        }
        text += String.fromCodePoint(point); i+=count;
      }
      return text;
    }
  }
  class Headers {
    #values = new Map();
    constructor(init = {}) {
      const values = init instanceof Headers || Array.isArray(init) || typeof init[Symbol.iterator] === 'function' ? init : Object.entries(init);
      for (const [name, value] of values) if (value != null) this.append(name,value);
    }
    append(name,value) {
      name=String(name).toLowerCase();
      const prior=this.#values.get(name);
      this.#values.set(name,prior===undefined?String(value).trim():prior+', '+String(value).trim());
    }
    set(name,value) { this.#values.set(String(name).toLowerCase(),String(value).trim()); }
    delete(name) { this.#values.delete(String(name).toLowerCase()); }
    has(name) { return this.#values.has(String(name).toLowerCase()); }
    get(name) { return this.#values.get(String(name).toLowerCase()) ?? null; }
    entries() { return this.#values.entries(); }
    forEach(fn, self) { for(const [name,value] of this.#values) fn.call(self,value,name,this); }
    [Symbol.iterator]() { return this.entries(); }
  }
  class ReadableStream {
    #source;
    #queue=[];
    #waiters=[];
    #size=0;
    #closed=false;
    #failure;
    #pulling=false;
    #started=false;
    #locked=false;
    #controller;
    constructor(source={}) {
      this.#source=source;
      this.#controller={
        enqueue: chunk => this.#enqueue(chunk),
        close: () => this.#close(),
        error: error => this.#error(error),
        get desiredSize() { return 1; },
      };
      // Web Streams invokes start synchronously, before returning the stream.
      // MCP captures its controller during construction to publish the first SSE frame.
      let started;
      try { started=source.start?.(this.#controller); }
      catch(error) { this.#error(error); return; }
      Promise.resolve(started).then(()=>{
        this.#started=true; this.#pump();
      },error=>this.#error(error));
    }
    #enqueue(chunk) {
      if (this.#closed || this.#failure) throw new TypeError('Stream is closed');
      const read=this.#waiters.shift();
      if(read) { read.resolve({value:chunk,done:false}); return; }
      const size=chunk?.byteLength ?? 1;
      this.#size+=size;
      if(this.#queue.length>=256 || this.#size>8*1024*1024) {
        this.#error(new Error('HTTP stream buffer limit exceeded')); return;
      }
      this.#queue.push(chunk);
    }
    #close() {
      if(this.#closed) return;
      this.#closed=true;
      if(!this.#queue.length) for(const r of this.#waiters.splice(0))r.resolve({done:true});
    }
    #error(error) {
      this.#closed=true; this.#failure=error instanceof Error?error:new Error(String(error));
      this.#queue.length=0;this.#size=0;
      for(const r of this.#waiters.splice(0))r.reject(this.#failure);
    }
    #pump() {
      if(!this.#started||this.#pulling||this.#closed||!this.#source.pull||!this.#waiters.length) return;
      this.#pulling=true;
      Promise.resolve().then(()=>this.#source.pull(this.#controller)).then(()=>{
        this.#pulling=false;
        this.#pump();
      },error=>{this.#pulling=false;this.#error(error);});
    }
    #read() {
      if(this.#failure) return Promise.reject(this.#failure);
      if(this.#queue.length) {
        const value=this.#queue.shift();this.#size-=value?.byteLength??1;
        return Promise.resolve({value,done:false});
      }
      if(this.#closed) return Promise.resolve({done:true});
      const promise=new Promise((resolve,reject)=>this.#waiters.push({resolve,reject}));
      this.#pump();
      return promise;
    }
    async cancel(reason) {
      this.#queue.length=0;this.#size=0;this.#close();
      return this.#source.cancel?.(reason);
    }
    getReader() {
      if(this.#locked)throw new TypeError('Stream is locked');
      this.#locked=true;
      let released=false;
      return {
        read:()=>released?Promise.reject(new TypeError('Reader released')):this.#read(),
        cancel:reason=>this.cancel(reason),
        releaseLock:()=>{released=true;this.#locked=false;},
      };
    }
  }
  function bodyStream(body) {
    if(body==null) return null;
    if(body instanceof ReadableStream) return body;
    const data=bytesOf(body);
    return new ReadableStream({start(controller) { if(data.length)controller.enqueue(data);controller.close(); }});
  }
  async function readBody(body) {
    if(!body)return new Uint8Array();
    const reader=body.getReader(),chunks=[];
    let size=0;
    try {
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        const bytes=bytesOf(value);size+=bytes.length;chunks.push(bytes);
        if(size>8*1024*1024)throw new Error('HTTP body too large');
      }
    } finally {reader.releaseLock();}
    const result=new Uint8Array(size);let offset=0;
    for(const item of chunks){result.set(item,offset);offset+=item.length;}
    return result;
  }
  class Request {
    constructor(url,init={}) {
      this.url=String(url);this.method=String(init.method??'GET').toUpperCase();
      this.headers=new Headers(init.headers);this.signal=init.signal??new AbortController().signal;
      this._source=init.body??null;this.body=bodyStream(this._source);
    }
    clone() {return new Request(this.url,{method:this.method,headers:this.headers,signal:this.signal,body:this._source});}
    async text(){return new TextDecoder().decode(await readBody(this.body));}
    async json(){return JSON.parse(await this.text());}
  }
  class Response {
    constructor(body=null,init={}) {
      this.status=init.status??200;this.statusText=init.statusText??'';
      this.headers=new Headers(init.headers);this.body=bodyStream(body);
      if(typeof body==='string'&&!this.headers.has('content-type'))this.headers.set('content-type','text/plain;charset=UTF-8');
      this.ok=this.status>=200&&this.status<300;
    }
    static json(value,init={}) {
      const headers=new Headers(init.headers);
      if(!headers.has('content-type'))headers.set('content-type','application/json');
      return new Response(JSON.stringify(value),{...init,headers});
    }
    async text(){return new TextDecoder().decode(await readBody(this.body));}
    async json(){return JSON.parse(await this.text());}
  }
  globalThis.TextEncoder??=TextEncoder;
  globalThis.TextDecoder??=TextDecoder;
  globalThis.Headers??=Headers;
  globalThis.ReadableStream??=ReadableStream;
  globalThis.Request??=Request;
  globalThis.Response??=Response;
  // Process-local adapter to the registered mono.http-server service.
  globalThis.http = Object.freeze({
    async listen(options) {
      const result = JSON.parse(await hostRequest('http.listen',JSON.stringify(options)));
      if(!result.ok) throw new Error(result.error.message);
      return result.data;
    },
    async describe() {
      const result=JSON.parse(await hostRequest('http.describe','{}'));
      if(!result.ok)throw new Error(result.error.message);
      return result.data;
    },
    async close() {
      const result=JSON.parse(await hostRequest('http.close','{}'));
      if(!result.ok)throw new Error(result.error.message);
      return result.data;
    },
  });
})();
