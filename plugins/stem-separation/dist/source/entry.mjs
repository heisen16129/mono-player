// backend/service.mjs
import { mkdirSync as mkdirSync4 } from "node:fs";
import { join as join4 } from "node:path";
import { homedir } from "node:os";

// backend/environment.mjs
import { existsSync as existsSync2, mkdirSync as mkdirSync2 } from "node:fs";
import { join as join2 } from "node:path";
import { fileURLToPath } from "node:url";

// backend/process.mjs
import { spawn } from "node:child_process";
function run(program, args, { signal, env, onLine, input, timeout = 18e5 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("\u5DF2\u53D6\u6D88"));
    const child = spawn(program, args, { windowsHide: true, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let tail = "", buffer = "", settled = false, eventError;
    const stop = () => {
      if (process.platform === "win32" && child.pid) {
        const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        killer.on("error", () => child.kill());
      } else child.kill();
    };
    const timer = setTimeout(stop, timeout);
    signal?.addEventListener("abort", stop, { once: true });
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      error ? reject(error) : resolve(tail);
    };
    child.stderr.on("data", (data) => {
      tail = (tail + data.toString()).slice(-16e3);
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data) => {
      buffer += data;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          onLine?.(line);
        } catch (error) {
          eventError = error;
          stop();
        }
      }
    });
    child.on("error", finish);
    child.on("close", (code) => finish(signal?.aborted ? new Error("\u5DF2\u53D6\u6D88") : eventError || (code === 0 ? null : new Error(tail || `\u8FDB\u7A0B\u9000\u51FA\uFF1A${code}`))));
    child.stdin.on("error", () => {
    });
    child.stdin.end(input);
  });
}

// backend/bootstrap.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
async function prepareUv(root, signal) {
  const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];
  const platform = { win32: "pc-windows-msvc", darwin: "apple-darwin", linux: "unknown-linux-musl" }[process.platform];
  if (!arch || !platform) throw new Error("\u5F53\u524D\u7CFB\u7EDF\u6682\u4E0D\u652F\u6301\u81EA\u52A8\u51C6\u5907\u73AF\u5883\uFF0C\u8BF7\u914D\u7F6E Python \u8DEF\u5F84");
  const asset = `uv-${arch}-${platform}`, extension = process.platform === "win32" ? "zip" : "tar.gz";
  const tools = join(root, "tools");
  mkdirSync(tools, { recursive: true });
  const executable = process.platform === "win32" ? join(tools, "uv.exe") : join(tools, asset, "uv");
  if (existsSync(executable)) return executable;
  const base = `https://github.com/astral-sh/uv/releases/download/0.10.7/${asset}.${extension}`;
  const response = async (url) => {
    const result = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(12e4)]) });
    if (!result.ok) throw new Error(`\u73AF\u5883\u7EC4\u4EF6\u4E0B\u8F7D\u5931\u8D25\uFF1A${result.status}`);
    return result;
  };
  const expected = (await (await response(`${base}.sha256`)).text()).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/i.test(expected)) throw new Error("\u7EC4\u4EF6\u6821\u9A8C\u4FE1\u606F\u65E0\u6548");
  const chunks = [];
  let size = 0;
  for await (const chunk of (await response(base)).body) {
    size += chunk.length;
    if (size > 64 * 1024 * 1024) throw new Error("\u7EC4\u4EF6\u8D85\u51FA\u5927\u5C0F\u9650\u5236");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (createHash("sha256").update(bytes).digest("hex") !== expected.toLowerCase()) throw new Error("\u7EC4\u4EF6\u6587\u4EF6\u6821\u9A8C\u5931\u8D25");
  const archive = join(tools, `uv.${extension}`);
  writeFileSync(archive, bytes);
  const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  if (process.platform === "win32" && !existsSync(tar)) throw new Error("\u627E\u4E0D\u5230 Windows \u7CFB\u7EDF\u89E3\u538B\u5DE5\u5177 tar.exe\uFF0C\u53EF\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u6307\u5B9A\u5DF2\u6709\u7684 Python \u73AF\u5883");
  await run(tar, ["-xf", archive, "-C", tools], { signal, timeout: 6e4 });
  if (!existsSync(executable)) throw new Error("\u73AF\u5883\u7EC4\u4EF6\u89E3\u538B\u5931\u8D25");
  return executable;
}

// backend/environment.mjs
var backend = fileURLToPath(new URL("./backend/", import.meta.url));
var Environment = class {
  constructor(root, config) {
    this.root = root;
    this.config = config;
    this.status = { stage: "idle", message: "\u8BF7\u68C0\u67E5\u8FD0\u884C\u73AF\u5883", pythonPath: null };
  }
  busy() {
    return ["checking", "installing", "cancelling"].includes(this.status.stage);
  }
  async getStatus() {
    const previous = this.status;
    if (previous.stage === "ready") {
      const config = await this.config();
      if (this.status === previous && this.configuredPythonPath !== config.pythonPath) {
        this.status = { stage: "idle", message: "Python \u8BBE\u7F6E\u5DF2\u66F4\u6539\uFF0C\u8BF7\u68C0\u67E5\u8FD0\u884C\u73AF\u5883", pythonPath: null };
      }
    }
    return this.status;
  }
  begin(install = false) {
    if (this.busy()) return this.status;
    this.abort = new AbortController();
    this.status = { stage: install ? "installing" : "checking", message: "\u6B63\u5728\u68C0\u67E5\u5206\u79BB\u73AF\u5883\u2026", pythonPath: null };
    this.pending = this.prepare(install).catch((error) => {
      this.status = { stage: this.abort.signal.aborted ? "cancelled" : "error", message: error.message, pythonPath: null };
    });
    return this.status;
  }
  cancel() {
    if (this.busy()) {
      this.status.stage = "cancelling";
      this.abort.abort();
    }
  }
  async prepare(install) {
    const config = await this.config();
    this.configuredPythonPath = config.pythonPath;
    const python = join2(this.root, "venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
    const candidates = [
      config.pythonPath,
      python,
      process.env.LOCALAPPDATA && join2(process.env.LOCALAPPDATA, "MonoDemucs/Scripts/python.exe")
    ].filter((p) => p && existsSync2(p));
    const temporary = join2(this.root, "tmp");
    mkdirSync2(temporary, { recursive: true });
    const options = { signal: this.abort.signal, env: {
      TORCH_HOME: join2(this.root, "models"),
      TEMP: temporary,
      TMP: temporary,
      TMPDIR: temporary
    } };
    for (const path of [...new Set(candidates)]) {
      try {
        await run(path, ["-I", "-u", join2(backend, "check_environment.py")], { ...options, timeout: 9e4 });
      } catch (error) {
        if (this.abort.signal.aborted) throw error;
        continue;
      }
      await this.prepareModel(path, options, install);
      return;
    }
    if (!install) {
      this.status = { stage: "missing", message: "\u9996\u6B21\u4F7F\u7528\u9700\u8981\u51C6\u5907\u5206\u79BB\u7EC4\u4EF6", pythonPath: null };
      return;
    }
    mkdirSync2(this.root, { recursive: true });
    this.status.message = "\u6B63\u5728\u51C6\u5907\u72EC\u7ACB Python \u73AF\u5883\u2026";
    const uv = await prepareUv(this.root, this.abort.signal);
    options.env.UV_PYTHON_INSTALL_DIR = join2(this.root, "python");
    options.env.UV_CACHE_DIR = join2(this.root, "cache");
    if (!existsSync2(python)) {
      await run(uv, ["venv", "--allow-existing", "--managed-python", "--python", "3.12", join2(this.root, "venv")], options);
    }
    this.status.message = "\u6B63\u5728\u5B89\u88C5\u5206\u79BB\u5F15\u64CE\u2026";
    await run(uv, [
      "pip",
      "install",
      "--python",
      python,
      "torch==2.5.1",
      "torchaudio==2.5.1",
      ...process.platform === "darwin" ? [] : ["--index-url", "https://download.pytorch.org/whl/cpu"]
    ], options);
    await run(uv, ["pip", "install", "--python", python, "-r", join2(backend, "requirements.txt")], options);
    await this.prepareModel(python, options, true);
  }
  async prepareModel(python, options, install) {
    if (install) this.status.message = "\u6B63\u5728\u51C6\u5907\u5206\u79BB\u6A21\u578B\u2026";
    try {
      await run(python, ["-I", "-u", join2(backend, "check_environment.py"), install ? "--prepare-model" : "--check-model"], options);
    } catch (error) {
      if (install || options.signal.aborted) throw error;
      this.status = { stage: "missing", message: "\u5206\u79BB\u6A21\u578B\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u70B9\u51FB\u4E00\u952E\u51C6\u5907", pythonPath: null };
      return;
    }
    this.status = { stage: "ready", message: "\u5206\u79BB\u73AF\u5883\u5DF2\u5C31\u7EEA", pythonPath: python };
  }
};

// backend/jobs.mjs
import { createHash as createHash2, randomUUID } from "node:crypto";
import { existsSync as existsSync3, mkdirSync as mkdirSync3, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync as writeFileSync2 } from "node:fs";
import { basename, extname, join as join3, relative, isAbsolute } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
var worker = fileURLToPath2(new URL("./backend/worker.py", import.meta.url));
var extensions = /* @__PURE__ */ new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wma", ".mp4"]);
function inside(root, path) {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\");
}
function collect(source, output) {
  const files = [];
  function visit(path) {
    const entry = statSync(path);
    if (entry.isFile()) {
      if (extensions.has(extname(path).toLowerCase())) files.push(path);
      return;
    }
    for (const item of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const next = join3(path, item.name);
      if (item.isSymbolicLink() || inside(output, next)) continue;
      if (item.isDirectory() || item.isFile()) visit(next);
    }
  }
  visit(realpathSync(source));
  return files;
}
function cacheKey(source) {
  const path = realpathSync(source), stat = statSync(path, { bigint: true });
  return createHash2("sha256").update(`htdemucs_6s:${path}:${stat.size}:${stat.mtimeNs}`).digest("hex");
}
var Jobs = class {
  constructor(root, environment, config, runner = run) {
    this.output = join3(root, "output");
    this.environment = environment;
    this.config = config;
    this.runner = runner;
    mkdirSync3(this.output, { recursive: true });
    this.batch = null;
    this.task = null;
  }
  busy() {
    return this.batch && ["scanning", "running", "cancelling"].includes(this.batch.stage);
  }
  cached(source) {
    const output = join3(this.output, cacheKey(source));
    try {
      const name = readFileSync(join3(output, "ready.txt"), "utf8").trim();
      const directory = realpathSync(join3(output, name));
      if (!inside(output, directory)) return null;
      const vocalsPath = join3(directory, "vocals.wav"), accompanimentPath = join3(directory, "accompaniment.wav");
      return existsSync3(vocalsPath) && existsSync3(accompanimentPath) ? { vocalsPath, accompanimentPath } : null;
    } catch {
      return null;
    }
  }
  start(source) {
    if (this.busy() || this.environment.busy()) throw new Error("\u5DF2\u6709\u4EFB\u52A1\u6B63\u5728\u8FD0\u884C\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5");
    if (this.environment.status.stage !== "ready") throw new Error("\u8BF7\u5148\u51C6\u5907\u5206\u79BB\u73AF\u5883");
    const files = collect(source, this.output);
    if (!files.length) throw new Error("\u6CA1\u6709\u652F\u6301\u7684\u97F3\u9891\u6587\u4EF6");
    this.abort = new AbortController();
    this.started = Date.now();
    this.task = null;
    this.task = {
      id: randomUUID(),
      pluginId: "org.mono.stem-separation",
      stage: "loading",
      progress: null,
      device: null,
      message: null,
      outputDir: this.output,
      vocalsPath: null,
      accompanimentPath: null
    };
    this.batch = {
      id: randomUUID(),
      stage: "running",
      elapsedMs: 0,
      source: basename(source),
      outputDir: this.output,
      message: null,
      current: null,
      items: files.map((path, i) => ({ id: `item:${i}`, source: basename(path), stage: "pending", message: null, vocalsPath: null, accompanimentPath: null }))
    };
    this.pending = this.execute(files);
    return this.batch;
  }
  cancel() {
    if (this.busy()) {
      this.batch.stage = "cancelling";
      this.abort.abort();
    }
  }
  snapshot() {
    if (this.busy()) this.batch.elapsedMs = Date.now() - this.started;
    return this.batch;
  }
  async execute(files) {
    try {
      const config = await this.config();
      const device = config.device || "auto";
      if (!["auto", "cpu", "cuda", "mps"].includes(device)) throw new Error("\u4E0D\u652F\u6301\u7684\u8BA1\u7B97\u8BBE\u5907");
      for (const [i, source] of files.entries()) {
        if (this.abort.signal.aborted) break;
        const item = this.batch.items[i], cached = this.cached(source);
        if (cached) {
          Object.assign(item, cached, { stage: "done" });
          if (i === 0) Object.assign(this.task, cached, { stage: "done", progress: 100 });
          continue;
        }
        const parent = join3(this.output, cacheKey(source)), output = join3(parent, randomUUID());
        mkdirSync3(output, { recursive: true });
        const task = this.task = {
          id: i === 0 ? this.task.id : randomUUID(),
          pluginId: "org.mono.stem-separation",
          stage: "loading",
          progress: null,
          device: null,
          message: null,
          outputDir: output,
          vocalsPath: null,
          accompanimentPath: null
        };
        this.batch.current = task;
        item.stage = "running";
        try {
          const request = { source, outputDir: output, cacheDir: join3(this.environment.root, "models"), model: "htdemucs_6s", device };
          await this.runner(this.environment.status.pythonPath, ["-I", "-u", worker, JSON.stringify(request)], {
            signal: this.abort.signal,
            timeout: 864e5,
            onLine: (line) => {
              const event = JSON.parse(line);
              Object.assign(task, event, event.stage === "done" ? { stage: "exporting" } : {});
              if (event.stage === "error") throw new Error(event.message);
            }
          });
          if (this.abort.signal.aborted) throw new Error("\u5DF2\u53D6\u6D88");
          const vocalsPath = join3(output, "vocals.wav"), accompanimentPath = join3(output, "accompaniment.wav");
          if (!existsSync3(vocalsPath) || !existsSync3(accompanimentPath)) throw new Error("\u5206\u79BB\u8F93\u51FA\u4E0D\u5B8C\u6574");
          writeFileSync2(join3(parent, "ready.txt"), basename(output));
          Object.assign(task, { stage: "done", progress: 100, vocalsPath, accompanimentPath });
          Object.assign(item, { stage: "done", vocalsPath, accompanimentPath });
        } catch (error) {
          rmSync(output, { recursive: true, force: true });
          Object.assign(task, { stage: this.abort.signal.aborted ? "cancelled" : "error", message: error.message });
          Object.assign(item, { stage: task.stage, message: error.message });
        }
      }
      this.batch.stage = this.abort.signal.aborted ? "cancelled" : this.batch.items.some((item) => item.stage === "error") ? "error" : "done";
    } catch (error) {
      this.batch.stage = this.abort.signal.aborted ? "cancelled" : "error";
      this.batch.message = error.message;
    } finally {
      if (this.task && !["done", "error", "cancelled"].includes(this.task.stage)) Object.assign(this.task, { stage: this.batch.stage, message: this.batch.message });
      this.batch.elapsedMs = Date.now() - this.started;
    }
  }
};

// control.json
var control_default = {
  serviceId: "org.mono.stem-separation.control",
  version: "1.0.0",
  methods: {
    getEnvironment: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    checkEnvironment: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    prepareEnvironment: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    cancelEnvironment: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    getBatch: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    getTask: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    startBatch: {
      input: {
        type: "object",
        properties: {
          source: {
            type: "string",
            minLength: 1,
            maxLength: 32768
          }
        },
        required: [
          "source"
        ],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    cancelBatch: {
      input: {
        type: "object",
        properties: {
          taskId: {
            type: "string",
            maxLength: 128
          }
        },
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    },
    getOutputDirectory: {
      input: {
        type: "object",
        properties: {},
        required: [],
        additionalProperties: false
      },
      output: {
        type: "string"
      }
    }
  }
};

// backend/service.mjs
var service_default = {
  inject: ["remote", "mono.host"],
  async apply(ctx) {
    const data = join4(homedir(), ".mono", "plugin-data", "org.mono.stem-separation");
    mkdirSync4(data, { recursive: true });
    const config = async () => (await ctx.get("mono.host").request("config.get", {})).value;
    const environment = new Environment(join4(data, "environment"), config);
    const jobs = new Jobs(data, environment, config);
    const methods = {
      getEnvironment: () => jobs.busy() ? environment.status : environment.getStatus(),
      checkEnvironment: () => {
        if (jobs.busy()) throw new Error("\u5206\u79BB\u4EFB\u52A1\u6B63\u5728\u8FD0\u884C");
        return environment.begin();
      },
      prepareEnvironment: () => {
        if (jobs.busy()) throw new Error("\u5206\u79BB\u4EFB\u52A1\u6B63\u5728\u8FD0\u884C");
        return environment.begin(true);
      },
      cancelEnvironment: () => environment.cancel(),
      getBatch: () => jobs.snapshot(),
      getTask: () => jobs.task,
      startBatch: ({ source }) => jobs.start(source),
      cancelBatch: ({ taskId } = {}) => {
        if (taskId && taskId !== jobs.task?.id) throw new Error("\u5206\u79BB\u4EFB\u52A1\u5DF2\u6539\u53D8");
        return jobs.cancel();
      },
      getOutputDirectory: () => jobs.output
    };
    ctx.provide(control_default.serviceId, Object.fromEntries(Object.entries(methods).map(([name, method]) => [name, async (params) => JSON.stringify(await method(params) ?? null)])));
    ctx.remote.expose({ namespace: control_default.serviceId, service: control_default.serviceId, version: control_default.version, methods: control_default.methods });
    ctx.effect(() => async () => {
      jobs.cancel();
      environment.cancel();
      await Promise.allSettled([jobs.pending, environment.pending]);
    });
  }
};
export {
  service_default as default
};
