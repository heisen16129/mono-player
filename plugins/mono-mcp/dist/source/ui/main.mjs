// ../../packages/plugin-contracts/src/subprocess.ts
var SUBPROCESS_LIMITS = {
  minTimeoutMs: 100,
  maxTimeoutMs: 1e4,
  claimTimeoutMs: 3e4,
  resultTtlMs: 6e5,
  shutdownTimeoutMs: 2e3,
  killReserveMs: 100,
  maxStreamRetainedBytes: 4 * 1024 * 1024,
  maxProcessRetainedBytes: 8 * 1024 * 1024,
  maxGlobalRetainedBytes: 64 * 1024 * 1024,
  maxOwnerProcesses: 8,
  maxGlobalProcesses: 32,
  maxOwnerRecords: 1024,
  maxGlobalRecords: 8192,
  maxChunkBytes: 65536,
  maxEventChunkBytes: 16384,
  maxPendingInputBytes: 262144,
  maxPendingInputChunks: 16,
  maxPendingEventBytes: 262144,
  maxPendingEvents: 64,
  maxOwnerSubscriptions: 32,
  maxGlobalSubscriptions: 256,
  maxOwnerWaiters: 32,
  maxGlobalWaiters: 256,
  maxSpecBytes: 65536,
  maxArgs: 256,
  maxEnv: 256
};

// ../../packages/plugin-contracts/src/index.ts
var HOST_API_VERSION = 2;
var hostResponseCodes = {
  CANCELLED: 2,
  INVALID_ARGUMENT: 3,
  UNSUPPORTED: 4,
  PERMISSION_DENIED: 5,
  NOT_FOUND: 6,
  CONFLICT: 7,
  PLUGIN_DISABLED: 8,
  SERVICE_UNAVAILABLE: 9,
  INTERNAL: 10
};
function hostErrorFromResponseCode(code) {
  const name = Object.keys(hostResponseCodes).find((key) => hostResponseCodes[key] === code);
  return name;
}

// ../../src/plugins/connection/late-capability.ts
var allocations = {
  "services.resolve": ["services.release", "handle"],
  "services.events.subscribe": ["services.events.unsubscribe", "subscriptionId"],
  "services.resources.prepare": ["services.resources.release", "referenceId"]
};
function allocatesCapability(method) {
  return Object.hasOwn(allocations, method);
}
function lateCapabilityRelease(method, value) {
  if (!allocatesCapability(method) || !value || typeof value !== "object") return;
  const [release, field] = allocations[method];
  const id = value[field];
  if (typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return { method: release, params: { [field]: id } };
}

// ../../src/plugins/connection/client.ts
var HostCallError = class extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "HostCallError";
  }
};
function timeoutValue(value = 5e3) {
  if (!Number.isFinite(value) || value < 1 || value > 3e4) throw new RangeError("Invalid request timeout");
  return value;
}
function createPageClient(port) {
  const pending = /* @__PURE__ */ new Map();
  const closeListeners = /* @__PURE__ */ new Set();
  const remoteListeners = /* @__PURE__ */ new Set();
  let sequence = 0;
  let closed = false;
  const subscriptions = /* @__PURE__ */ new Map();
  function close(notify) {
    if (closed) return;
    closed = true;
    for (const listener of [...closeListeners]) {
      try {
        listener();
      } catch {
        console.warn("Plugin close listener failed");
      }
    }
    closeListeners.clear();
    subscriptions.clear();
    for (const receiver of remoteListeners) receiver.closed(new Error("Plugin connection is closed"));
    remoteListeners.clear();
    if (notify) {
      try {
        port.postMessage({ type: "mono.host.disconnect", apiVersion: HOST_API_VERSION });
      } catch {
      }
    }
    port.close();
    for (const request of pending.values()) request.reject(new Error("Plugin connection is closed"));
    pending.clear();
  }
  port.onmessage = async (event) => {
    const value = event.data;
    if (value?.type === "mono.remote.event" || value?.type === "mono.remote.event-end") {
      if (typeof value.session !== "string" || typeof value.subscriptionId !== "string") {
        close(true);
        return;
      }
      for (const receiver of [...remoteListeners]) void Promise.resolve().then(() => receiver.listener(value)).catch((error) => {
        try {
          receiver.closed(error);
        } catch {
          console.warn("Remote event close listener failed");
        }
      });
      return;
    }
    if (value?.type === "mono.host.event") {
      if (Object.keys(value).sort().join(",") !== "apiVersion,data,sequence,topic,type" || value.apiVersion !== HOST_API_VERSION || typeof value.topic !== "string" || !Number.isSafeInteger(value.sequence) || value.sequence < 1) {
        close(true);
        return;
      }
      try {
        if (new TextEncoder().encode(JSON.stringify(value)).byteLength > 32 * 1024) {
          close(true);
          return;
        }
        const current = subscriptions.get(value.topic);
        if (current && current.delivering) {
          close(true);
          return;
        }
        if (current && value.sequence > current.sequence) {
          current.sequence = value.sequence;
          current.delivering = true;
          try {
            await current.listener(value.data);
          } catch {
            console.warn("Plugin event listener failed");
          } finally {
            current.delivering = false;
          }
          if (closed || subscriptions.get(value.topic) !== current) return;
        }
        port.postMessage({ type: "mono.host.event.ack", apiVersion: HOST_API_VERSION, sequence: value.sequence });
      } catch {
        close(true);
      }
      return;
    }
    if (value?.type === "mono.host.closed" && value.apiVersion === HOST_API_VERSION) {
      close(false);
      return;
    }
    if (!value || typeof value !== "object" || typeof value.requestId !== "string") return;
    const request = pending.get(value.requestId);
    if (!request) return;
    const keys = Object.keys(value).sort().join(",");
    if (keys !== "code,data,message,requestId" || typeof value.message !== "string") {
      close(true);
    } else if (value.code === 1) {
      request.resolve(value.data);
    } else {
      const code = hostErrorFromResponseCode(value.code);
      if (code) request.reject(new HostCallError(code, value.message, value.data ?? void 0));
      else close(true);
    }
  };
  port.onmessageerror = () => close(true);
  port.start();
  const client2 = {
    async receiveRemoteEvents(listener, onClosed) {
      if (closed) throw new Error("Plugin connection is closed");
      const receiver = { listener, closed: onClosed };
      remoteListeners.add(receiver);
      return () => {
        remoteListeners.delete(receiver);
      };
    },
    async subscribe(topic, listener) {
      if (closed) throw new Error("Plugin connection is closed");
      if (!topic || typeof topic !== "string" || typeof listener !== "function") throw new TypeError("Invalid event subscription");
      if (subscriptions.has(topic)) throw new HostCallError("CONFLICT", "Already subscribed");
      if (subscriptions.size >= 3) throw new HostCallError("CONFLICT", "Too many event topics");
      const active2 = { listener, sequence: 0, delivering: false };
      subscriptions.set(topic, active2);
      const stop = async () => {
        if (subscriptions.get(topic) !== active2) return;
        subscriptions.delete(topic);
        if (!closed) {
          try {
            await client2.request("events.unsubscribe", { topic });
          } catch (error) {
            close(true);
            throw error;
          }
        }
      };
      try {
        const initial = await client2.request("events.subscribe", { topic });
        return { initial, close: stop };
      } catch (error) {
        await stop().catch(() => {
        });
        throw error;
      }
    },
    request(method, params, options = {}) {
      if (closed) return Promise.reject(new Error("Plugin connection is closed"));
      if (options.signal?.aborted) return Promise.reject(new DOMException("Request aborted", "AbortError"));
      if (!/^[a-z][a-zA-Z0-9.]{0,127}$/.test(method)) return Promise.reject(new TypeError("Invalid host method"));
      if (pending.size >= 16) return Promise.reject(new HostCallError("CONFLICT", "Too many pending requests"));
      let timeout, wire;
      const requestId = `page-${++sequence}`;
      try {
        timeout = timeoutValue(options.timeoutMs);
        const encoded = JSON.stringify({ apiVersion: HOST_API_VERSION, requestId, method, params });
        wire = JSON.parse(encoded);
        if (!Object.hasOwn(wire, "params")) throw new TypeError("Parameters must be JSON");
      } catch (error) {
        return Promise.reject(error);
      }
      return new Promise((resolve, reject) => {
        let timer;
        let posted = false;
        const cancel = () => {
          if (!posted || !["services.call", "services.resources.prepare", "services.resources.read"].includes(method)) return;
          try {
            port.postMessage({ type: "mono.host.cancel", apiVersion: HOST_API_VERSION, requestId });
          } catch {
          }
        };
        const cleanup = () => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", abort);
          pending.delete(requestId);
        };
        const abandon = (error) => {
          cancel();
          cleanup();
          if (posted && allocatesCapability(method)) {
            pending.set(requestId, {
              resolve(value) {
                pending.delete(requestId);
                const release = lateCapabilityRelease(method, value);
                if (!closed && release) void client2.request(release.method, release.params).catch(() => {
                });
              },
              reject() {
                pending.delete(requestId);
              }
            });
          }
          reject(error);
        };
        const abort = () => abandon(new DOMException("Request aborted", "AbortError"));
        pending.set(requestId, {
          resolve(value) {
            cleanup();
            resolve(value);
          },
          reject(error) {
            cleanup();
            reject(error);
          }
        });
        options.signal?.addEventListener("abort", abort, { once: true });
        if (options.signal?.aborted) {
          abort();
          return;
        }
        timer = setTimeout(() => abandon(new DOMException("Request deadline exceeded", "TimeoutError")), timeout);
        try {
          port.postMessage(wire);
          posted = true;
        } catch {
          pending.get(requestId)?.reject(new Error("Cannot send plugin request"));
        }
      });
    },
    onClose(listener) {
      if (closed) {
        listener();
        return () => {
        };
      }
      closeListeners.add(listener);
      return () => {
        closeListeners.delete(listener);
      };
    },
    close: () => close(true)
  };
  return client2;
}

// ../../src/plugins/remote-client/id.ts
function createRemoteId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ../../src/plugins/remote-client/events.ts
function createRemoteEvents(client2, handle, topics, active2) {
  const subscriptions = /* @__PURE__ */ new Set();
  return {
    close() {
      for (const stop of subscriptions) void stop(false);
      subscriptions.clear();
    },
    async subscribe(topic, listener, options) {
      if (!active2()) throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
      if (!topics.has(topic)) throw new HostCallError("PERMISSION_DENIED", "Remote event is not available");
      if (typeof listener !== "function") throw new TypeError("Invalid remote event listener");
      const subscriptionId = createRemoteId();
      const deferActivation = options?.deferActivation === true;
      let ready;
      const registration = new Promise((resolve) => {
        ready = resolve;
      });
      let releasePush, finishPush;
      let registered = false, closed = false, closing;
      const stop = (notify = true) => {
        closed = true;
        ready(false);
        releasePush?.();
        finishPush?.();
        subscriptions.delete(stop);
        if (!registered) return Promise.resolve();
        return closing ??= notify ? client2.request("services.events.unsubscribe", { subscriptionId }) : Promise.resolve();
      };
      if (!active2()) {
        await stop().catch(() => {
        });
        throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
      }
      subscriptions.add(stop);
      if (client2.receiveRemoteEvents) {
        let release;
        let resolveDone, rejectDone;
        const done = new Promise((resolve, reject) => {
          resolveDone = resolve;
          rejectDone = reject;
        });
        void done.catch(() => {
        });
        let sequence = 0, delivering = false;
        finishPush = resolveDone;
        const terminate = (error) => {
          if (error) rejectDone(error);
          else resolveDone();
          release?.();
          void stop().catch(() => {
          });
        };
        try {
          release = await client2.receiveRemoteEvents(async (frame) => {
            if (closed || frame.subscriptionId !== subscriptionId) return;
            const requiresAck = await registration;
            if (closed) return;
            if (frame.type === "mono.remote.event-end") {
              terminate(frame.error);
              return;
            }
            if (!Number.isSafeInteger(frame.sequence) || frame.sequence < 1) {
              terminate(Error("Invalid event sequence"));
              return;
            }
            if (frame.sequence <= sequence) return;
            if (!requiresAck) {
              sequence = frame.sequence;
              try {
                await listener(frame.data);
              } catch (error) {
                terminate(error);
              }
              return;
            }
            if (delivering) {
              terminate(Error("Concurrent event delivery"));
              return;
            }
            delivering = true;
            try {
              await listener(frame.data);
              if (!closed) {
                sequence = frame.sequence;
                delivering = false;
                await client2.request("services.events.ack", { subscriptionId, sequence, topic });
              }
            } catch (error) {
              terminate(error);
            } finally {
              delivering = false;
            }
          }, terminate);
          releasePush = release;
          if (closed || !active2()) {
            release();
            throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
          }
          const response = await client2.request("services.events.subscribe", { handle, topic, subscriptionId, deferActivation, ...options?.bandCount === void 0 ? {} : { bandCount: options.bandCount } }, options);
          if (response?.subscriptionId !== subscriptionId) throw new HostCallError("SERVICE_UNAVAILABLE", "Invalid event subscription");
          registered = true;
          if (closed || !active2()) throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
          if (typeof response.requiresAck !== "boolean") throw new HostCallError("SERVICE_UNAVAILABLE", "Invalid event subscription");
          ready(response.requiresAck);
        } catch (error) {
          terminate(error);
          throw error;
        }
        let activation;
        return {
          activate: () => closed ? Promise.reject(new HostCallError("PLUGIN_DISABLED", "Remote subscription is closed")) : deferActivation ? activation ??= client2.request("services.events.activate", { subscriptionId }, options).catch((error) => {
            activation = void 0;
            throw error;
          }) : Promise.resolve(),
          close: () => stop(),
          done
        };
      }
      await stop().catch(() => {
      });
      throw new HostCallError("UNSUPPORTED", "Remote event push transport unavailable");
    }
  };
}

// ../../packages/plugin-contracts/src/remote.ts
var OPERATION_STATES = Object.freeze(["queued", "dispatched", "succeeded", "failed", "cancelled", "unknown", "rejected"]);

// ../../src/plugins/remote-client/operations.ts
function validateOperationStatus(value, id) {
  if (!value || value.operationId !== id || !OPERATION_STATES.includes(value.state) || typeof value.cancelRequested !== "boolean" || typeof value.finished !== "boolean" || value.progress !== void 0 && (!value.progress || !Number.isInteger(value.progress.completed) || !Number.isInteger(value.progress.total) || value.progress.total < 1 || value.progress.total > 1e6 || value.progress.completed < 0 || value.progress.completed > value.progress.total)) throw new HostCallError("SERVICE_UNAVAILABLE", "Invalid operation receipt");
  return value;
}

// ../../src/plugins/remote-client/services.ts
function createRemoteServices(client2) {
  return {
    async resolve(serviceId, options) {
      const descriptor = await client2.request("services.resolve", { serviceId }, options);
      if (!descriptor || typeof descriptor.handle !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(descriptor.handle) || descriptor.serviceId !== serviceId || !descriptor.methods || typeof descriptor.methods !== "object") throw new HostCallError("SERVICE_UNAVAILABLE", "Invalid remote descriptor");
      const handle = descriptor.handle, methods = new Set(Object.keys(descriptor.methods));
      let active2 = true, closing;
      const events = createRemoteEvents(client2, handle, new Set(Object.keys(descriptor.events ?? {})), () => active2);
      const call = async (method, params, options2) => {
        if (!active2) throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
        if (!methods.has(method)) throw new HostCallError("PERMISSION_DENIED", "Remote method is not available");
        if (options2?.durable && !options2.operationId) throw new HostCallError("INVALID_ARGUMENT", "Durable calls require an operation identifier");
        const result = await client2.request("services.call", { handle, method, params, ...options2?.delegation ? { delegation: options2.delegation } : {}, ...options2?.operationId ? { operationId: options2.operationId } : {}, ...options2?.durable ? { durable: true } : {} }, options2);
        if (!active2) throw new HostCallError("PLUGIN_DISABLED", "Remote service handle is closed");
        return result;
      };
      const status = async (operationId) => {
        const value = await client2.request("services.operations.status", { handle, operationId });
        return validateOperationStatus(value, operationId);
      };
      return {
        descriptor,
        subscribe: events.subscribe,
        call,
        status,
        startCall(method, params, options2 = {}) {
          const id = options2.operationId ?? createRemoteId(), controller = new AbortController(), signal = options2.signal, abort = () => controller.abort();
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) abort();
          const result = call(method, params, { ...options2, operationId: id, signal: controller.signal }).finally(() => signal?.removeEventListener("abort", abort));
          void result.catch(() => {
          });
          return { operationId: id, result, cancel: abort, status: () => status(id) };
        },
        close() {
          active2 = false;
          events.close();
          return closing ??= client2.request("services.release", { handle });
        }
      };
    }
  };
}

// ../../src/plugins/remote-client/pageGateway.ts
function createPageGateway(client2) {
  let active2 = true;
  const handles = /* @__PURE__ */ new Set();
  const services = createRemoteServices(client2);
  client2.onClose?.(() => {
    active2 = false;
    for (const handle of [...handles]) void handle.close().catch(() => {
    });
  });
  const gateway = {
    async resolve(serviceId, options) {
      if (!active2) throw new HostCallError("PLUGIN_DISABLED", "Page gateway is closed");
      const remote = await services.resolve(serviceId, options);
      if (!active2) {
        await remote.close().catch(() => {
        });
        throw new HostCallError("PLUGIN_DISABLED", "Page gateway is closed");
      }
      const handle = { ...remote, close() {
        handles.delete(handle);
        return remote.close();
      } };
      handles.add(handle);
      return handle;
    },
    async call(serviceId, method, params, options) {
      const remote = await gateway.resolve(serviceId, options);
      try {
        return await remote.call(method, params, options);
      } finally {
        await remote.close();
      }
    },
    async subscribe(serviceId, topic, listener, options) {
      const remote = await gateway.resolve(serviceId, options);
      try {
        const subscription = await remote.subscribe(topic, listener, options);
        const done = subscription.done.finally(() => remote.close());
        void done.catch(() => {
        });
        return { activate: subscription.activate, close: async () => {
          try {
            await subscription.close();
          } finally {
            await remote.close();
          }
        }, done };
      } catch (error) {
        await remote.close();
        throw error;
      }
    }
  };
  return gateway;
}

// ../../src/plugins/remote-client/client.ts
var unavailable = () => new HostCallError("PLUGIN_DISABLED", "Remote namespace is not mounted");
var validName = (value) => typeof value === "string" && /^[a-z][a-zA-Z0-9_-]{0,63}$/.test(value) && !["constructor", "prototype", "__proto__", "then", "toJSON"].includes(value);
function selection(value, limit) {
  if (!Array.isArray(value) || value.length > limit || value.some((name) => !validName(name)) || new Set(value).size !== value.length) throw new HostCallError("INVALID_ARGUMENT", "Invalid Remote selection");
  return [...value];
}
function createRemoteClient(gateway) {
  let active2 = true;
  let closing;
  const entries = /* @__PURE__ */ new Map();
  const client2 = /* @__PURE__ */ Object.create(null);
  const retire = (namespace, entry) => {
    entry.active = false;
    entry.controller.abort();
    if (entries.get(namespace) === entry) {
      entries.delete(namespace);
      delete client2[namespace];
    }
    return entry.closing ??= entry.handle?.close() ?? Promise.resolve();
  };
  const mount = (input, options) => {
    let namespace, methods, events;
    try {
      if (!active2) throw unavailable();
      if (!input || Object.keys(input).some((key) => !["namespace", "methods", "events", "expectedProvider"].includes(key)) || typeof input.namespace !== "string" || input.namespace.length > 128 || !input.namespace.split(".").every((part) => /^[a-z0-9][a-z0-9-]*$/.test(part))) throw new HostCallError("INVALID_ARGUMENT", "Invalid Remote namespace");
      namespace = input.namespace;
      methods = selection(input.methods, 64);
      events = selection(input.events ?? [], 32);
      if (!methods.length && !events.length) throw new HostCallError("INVALID_ARGUMENT", "Remote selection is empty");
      if (entries.has(namespace)) throw new HostCallError("CONFLICT", "Remote namespace is already mounted");
      if (options?.signal?.aborted) throw new DOMException("Request aborted", "AbortError");
    } catch (error) {
      return Promise.reject(error);
    }
    const expectedProvider = input.expectedProvider ? { ...input.expectedProvider } : void 0;
    const entry = { active: true, controller: new AbortController() };
    entries.set(namespace, entry);
    const abort = () => entry.controller.abort();
    options?.signal?.addEventListener("abort", abort, { once: true });
    const ready = (async () => {
      try {
        const handle = await gateway.resolve(namespace, { ...options, signal: entry.controller.signal });
        entry.handle = handle;
        if (expectedProvider && ["pluginId", "instanceId", "revision"].some((key) => handle.descriptor.provider[key] !== expectedProvider[key]))
          throw new HostCallError("PLUGIN_DISABLED", "Remote provider identity changed");
        if (!active2 || !entry.active || entry.controller.signal.aborted || entries.get(namespace) !== entry) {
          await handle.close();
          throw unavailable();
        }
        if (handle.descriptor.serviceId !== namespace || methods.some((method) => !Object.hasOwn(handle.descriptor.methods, method)) || events.some((topic) => !Object.hasOwn(handle.descriptor.events ?? {}, topic))) throw new HostCallError("PERMISSION_DENIED", "Remote selection is unavailable");
        const ensure = () => {
          if (!active2 || !entry.active || entries.get(namespace) !== entry) throw unavailable();
        };
        const api = /* @__PURE__ */ Object.create(null);
        for (const method of methods) Object.defineProperty(api, method, { enumerable: true, value: async (params, callOptions) => {
          ensure();
          const result = await handle.call(method, params, callOptions);
          ensure();
          return result;
        } });
        Object.defineProperties(api, {
          $subscribe: { value: async (topic, listener, requestOptions) => {
            ensure();
            if (!events.includes(topic)) throw new HostCallError("PERMISSION_DENIED", "Remote event was not imported");
            const subscription = await handle.subscribe(topic, (data) => {
              ensure();
              return listener(data);
            }, requestOptions);
            if (!entry.active || !active2) {
              await subscription.close();
              throw unavailable();
            }
            return subscription;
          } },
          $start: { value: (method, params, callOptions) => {
            ensure();
            if (!methods.includes(method)) throw new HostCallError("PERMISSION_DENIED", "Remote method was not imported");
            return handle.startCall(method, params, callOptions);
          } },
          $status: { value: (id) => {
            ensure();
            return handle.status(id);
          } },
          $close: { value: () => retire(namespace, entry) }
        });
        entry.api = Object.freeze(api);
        Object.defineProperty(client2, namespace, { configurable: true, enumerable: true, value: entry.api });
        return entry.api;
      } catch (error) {
        await retire(namespace, entry);
        throw error;
      } finally {
        options?.signal?.removeEventListener("abort", abort);
      }
    })();
    void ready.catch(() => {
    });
    return ready;
  };
  Object.defineProperties(client2, {
    $mount: { value: mount },
    $unmount: { value: (namespace) => {
      const entry = entries.get(namespace);
      return entry ? retire(namespace, entry) : Promise.resolve();
    } },
    $close: { value: () => closing ??= (async () => {
      active2 = false;
      await Promise.allSettled([...entries].map(([namespace, entry]) => retire(namespace, entry)));
    })() }
  });
  return client2;
}

// ../../src/plugin-host/isolated-page/connection.ts
function createConnectedPageClient(port) {
  const client2 = createPageClient(port), gateway = createPageGateway(client2), remote = createRemoteClient(gateway);
  client2.onClose?.(() => {
    void remote.$close();
  });
  return Object.assign(client2, { gateway, remote });
}

// ../../src/plugin-host/isolated-page/connect.ts
var connection;
function connectPageHost(options = {}) {
  if (connection) return connection;
  if (window.parent === window) return Promise.reject(new Error("Isolated page requires its host parent"));
  let timeout;
  try {
    timeout = timeoutValue(options.timeoutMs);
  } catch (error) {
    return Promise.reject(error);
  }
  connection = new Promise((resolve, reject) => {
    let timer;
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener("message", handshake);
      options.signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Connection aborted", "AbortError"));
    };
    const handshake = (event) => {
      if (event.source !== window.parent || event.data?.type !== "mono.host.connect") return;
      if (event.data.apiVersion !== HOST_API_VERSION) {
        for (const port of event.ports) port.close();
        cleanup();
        reject(new HostCallError("UNSUPPORTED", "Unsupported host API"));
        return;
      }
      if (Object.keys(event.data).sort().join(",") !== "apiVersion,type" || event.ports.length !== 1) return;
      cleanup();
      const client2 = createConnectedPageClient(event.ports[0]);
      window.addEventListener("pagehide", () => client2.close(), { once: true });
      resolve(client2);
    };
    window.addEventListener("message", handshake);
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) {
      abort();
      return;
    }
    timer = setTimeout(() => {
      cleanup();
      reject(new DOMException("Connection deadline exceeded", "TimeoutError"));
    }, timeout);
  });
  void connection.catch(() => {
    connection = void 0;
  });
  return connection;
}

// ui/theme.mjs
async function connectTheme(client2, apply) {
  const remote = await client2.remote.$mount({ namespace: "mono.ui-theme-host-service", methods: ["readAppearance"], events: ["appearanceChanged"] });
  let active2 = true, revision = -1;
  const deliver = (value) => {
    if (active2 && value.revision > revision) {
      revision = value.revision;
      apply(value);
    }
  };
  let subscription;
  try {
    subscription = await remote.$subscribe("appearanceChanged", deliver);
    void subscription.done.catch(() => {
    });
    try {
      deliver(await remote.readAppearance({}));
    } catch (error) {
      if (error.code !== "SERVICE_UNAVAILABLE") throw error;
    }
  } catch (error) {
    await subscription?.close().catch(() => {
    });
    await remote.$close().catch(() => {
    });
    throw error;
  }
  return async () => {
    active2 = false;
    try {
      await subscription.close();
    } finally {
      await remote.$close();
    }
  };
}

// ui/connection.mjs
function connectionState(config, status) {
  return { endpoint: status?.endpoint || `http://127.0.0.1:${config.port}/mcp`, token: status?.accessToken ?? config.accessToken ?? "" };
}
function connectionConfig(endpoint, token, includeToken = false) {
  return JSON.stringify({ mcpServers: { "mono-player": {
    type: "http",
    url: endpoint,
    ...token ? { headers: { Authorization: `Bearer ${includeToken ? token : "<\u8FDE\u63A5\u4EE4\u724C>"}` } } : {}
  } } }, null, 2);
}

// ui/main.mjs
var $ = (id) => document.getElementById(id);
var connecting = connectPageHost();
var resizeObserver;
var stopTheme;
function applyAppearance(theme) {
  if (!active) return;
  for (const [name, value] of Object.entries(theme.properties)) document.documentElement.style.setProperty(name, value);
  document.documentElement.style.colorScheme = theme.colorScheme;
}
var client;
var runtime;
var connection2;
var active = true;
var busy = false;
var generation = 0;
var manager = "mono.plugin-manager-host-service";
var service = "org.mono.mcp.control";
function buttons() {
  const running = runtime?.instance?.state === "running";
  $("start").disabled = busy || !runtime || !!runtime.instance;
  $("stop").disabled = busy || !runtime?.instance;
  $("restart").disabled = busy || !running;
  $("refresh").disabled = busy || !client;
  $("copy").disabled = !connection2;
}
function showCapabilities(items) {
  $("capabilities").replaceChildren();
  const tools = items.filter((item) => item.kind === "tools").length;
  $("capability-title").textContent = `\u53EF\u7528\u80FD\u529B \xB7 ${tools} \u4E2A\u5DE5\u5177 \xB7 ${items.length - tools} \u4E2A\u8D44\u6E90`;
  for (const item of items) {
    const details = document.createElement("details"), title = document.createElement("summary"), description = document.createElement("p");
    title.textContent = item.entry.title || item.entry.name;
    description.textContent = `${item.entry.name} \xB7 ${item.entry.description}`;
    details.append(title, description);
    $("capabilities").append(details);
  }
}
async function refresh() {
  const request = ++generation;
  const [next, config] = await Promise.all([client.gateway.call(manager, "ownRuntime", {}), client.request("config.get", {})]);
  if (!active || request !== generation) return;
  runtime = next;
  let status;
  if (runtime.instance?.state === "running") {
    status = { ...await client.gateway.call(service, "status", {}), ...await client.gateway.call(service, "connection", {}) };
    const capabilities = await client.gateway.call(service, "capabilities", {}, { timeoutMs: 3e4 });
    if (!active || request !== generation) return;
    showCapabilities(capabilities);
  } else showCapabilities([]);
  connection2 = connectionState(config.value, status);
  $("status").textContent = status?.running ? "\u8FD0\u884C\u4E2D" : runtime.instance ? "\u6B63\u5728\u91CA\u653E\u8D44\u6E90" : "\u5DF2\u505C\u6B62";
  $("endpoint").textContent = connection2.endpoint;
  $("config").textContent = connectionConfig(connection2.endpoint, connection2.token);
  buttons();
}
async function action(operation) {
  if (busy || !client) return;
  busy = true;
  buttons();
  $("error").hidden = true;
  try {
    if (operation !== "refresh") {
      await refresh();
      const identity = { pluginId: runtime.pluginId, revision: runtime.revision };
      if (runtime.instance && operation !== "start") {
        if (!await client.gateway.call(manager, "stopBackground", { ...identity, instanceId: runtime.instance.instanceId }, { timeoutMs: 3e4 })) throw Error("\u540E\u53F0\u6B63\u5728\u91CA\u653E\u8D44\u6E90\uFF0C\u8BF7\u7A0D\u540E\u5237\u65B0\u518D\u542F\u52A8\u3002");
      }
      if (operation !== "stop") await client.gateway.call(manager, "startBackground", identity, { timeoutMs: 3e4 });
    }
    await refresh();
  } catch (error) {
    if (active) {
      $("error").textContent = error.message || String(error);
      $("error").hidden = false;
    }
  } finally {
    if (active) {
      busy = false;
      buttons();
    }
  }
}
for (const name of ["start", "stop", "restart", "refresh"]) $(name).addEventListener("click", () => {
  void action(name);
});
$("copy").addEventListener("click", async () => {
  const text = connectionConfig(connection2.endpoint, connection2.token, true);
  try {
    await navigator.clipboard.writeText(text);
    $("feedback").textContent = "\u5DF2\u590D\u5236\u8FDE\u63A5\u914D\u7F6E\u3002";
  } catch {
    const field = $("manual-copy");
    field.value = text;
    field.hidden = false;
    field.focus();
    field.select();
    $("feedback").textContent = "\u81EA\u52A8\u590D\u5236\u4E0D\u53EF\u7528\uFF0C\u8BF7\u6309 Ctrl+C \u590D\u5236\u4E0B\u65B9\u5B8C\u6574\u914D\u7F6E\uFF08\u5305\u542B\u4EE4\u724C\uFF09\u3002";
  }
});
$("manual-copy").addEventListener("blur", () => {
  $("manual-copy").value = "";
  $("manual-copy").hidden = true;
});
window.addEventListener("pagehide", () => {
  active = false;
  generation++;
  connection2 = void 0;
  resizeObserver?.disconnect();
  void stopTheme?.().catch(() => {
  });
  client?.close();
}, { once: true });
void connecting.then(async (value) => {
  client = value;
  if (!active) {
    client.close();
    return;
  }
  stopTheme = await connectTheme(client, applyAppearance);
  if (!active) {
    await stopTheme();
    return;
  }
  resizeObserver = new ResizeObserver(() => {
    const height = Math.ceil($("panel").getBoundingClientRect().height);
    void client.request("page.resize", { height }).catch(() => {
    });
  });
  resizeObserver.observe($("panel"));
  void client.request("page.presented", {}).catch((error) => console.warn("Plugin presentation unavailable", error));
  await action("refresh");
}).catch((error) => {
  if (active) {
    $("error").textContent = error.message || String(error);
    $("error").hidden = false;
  }
});
