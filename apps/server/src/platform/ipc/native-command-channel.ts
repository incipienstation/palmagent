import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, rmSync } from "node:fs";
import { MessageChannel, receiveMessageOnPort, Worker, type MessagePort } from "node:worker_threads";
import { toUSVString } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";

function encodeCommand(body: object) {
  return JSON.stringify(body, (_key, value) => typeof value === "string" ? toUSVString(value) : value) + "\n";
}

/** Blocking owner calls preserve transaction ordering in the API.
 * Both pipes are unlinked before startup completes. EOF releases the child lease on API exit. */
export class NativeCommandChannel {
  private child: ChildProcess;
  private exited: Promise<void>;
  private input: number;
  private output: number;
  private closed = false;
  private busy = false;
  private readonly signal = new Int32Array(new SharedArrayBuffer(4));
  private readonly worker: Worker;
  private readonly port: MessagePort;
  private pending?: { timer: NodeJS.Timeout; resolve: (value: unknown) => void; reject: (error: Error) => void };

  constructor(binary: string, args: string[], inherited: number | (() => void) | undefined, private readonly onFailure?: () => void, notify?: () => void) {
    const directory = mkdtempSync(join(tmpdir(), "palmagent-ipc-"));
    const opened = new Set<number>();
    let spawned: ChildProcess | undefined;
    const open = (path: string, flags: number) => {
      const fd = openSync(path, flags);
      opened.add(fd);
      return fd;
    };
    try {
      const request = join(directory, "request"), reply = join(directory, "reply");
      execFileSync("mkfifo", ["-m", "600", request, reply]);
      // The temporary O_RDWR descriptors allow opening each end without waiting
      // for its peer. Closing both anchors restores ordinary broken-pipe semantics.
      open(request, constants.O_RDWR);
      open(reply, constants.O_RDWR);
      const childInput = open(request, constants.O_RDONLY);
      const childOutput = open(reply, constants.O_WRONLY);
      this.input = open(request, constants.O_WRONLY);
      this.output = open(reply, constants.O_RDONLY);
      this.child = spawned = spawn(binary, args, {
        stdio: [childInput, childOutput, "inherit", typeof inherited === "function" ? "pipe" : inherited ?? "ignore", notify ? "pipe" : "ignore"], env: {},
      });
      if (notify) {
        const wake = this.child.stdio[4]!;
        wake.on("data", () => { if (!this.closed) notify(); });
        wake.on("end", () => this.fail());
        wake.on("error", () => this.fail());
      }
      if (typeof inherited === "function") {
        const wake = this.child.stdio[3]!;
        wake.on("data", () => { if (!this.closed) inherited(); });
        wake.on("end", () => this.fail());
        wake.on("error", () => this.fail());
      }
      this.exited = new Promise(resolve => this.child.once("close", () => resolve()));
      this.child.once("close", () => this.fail());
      this.child.on("error", () => this.fail());
      // A blocking FIFO on the main thread cannot enforce a receipt deadline.
      // Let the kernel wake the worker, and wait once for the whole reply frame.
      const { port1, port2 } = new MessageChannel();
      this.port = port1;
      this.worker = new Worker(fifoWorker, { eval: true, execArgv: [], transferList: [port2],
        workerData: { port: port2, signal: this.signal, input: this.input, output: this.output } });
      this.worker.on("message", reply => {
        const pending = this.pending;
        if (!pending || typeof reply !== "string") return this.fail();
        try {
          pending.resolve(JSON.parse(reply));
          clearTimeout(pending.timer);
          this.pending = undefined;
        } catch { this.fail(); }
      });
      this.worker.on("error", () => this.fail());
      this.worker.on("exit", () => this.fail());
      opened.delete(this.input);
      opened.delete(this.output);
    } catch (error) {
      spawned?.kill("SIGKILL");
      throw error;
    } finally {
      for (const fd of opened) closeSync(fd);
      rmSync(directory, { recursive: true, force: true });
    }
  }

  // An execution host can keep consuming provider callbacks while its
  // previous batch commits. All requests enter the same FIFO. A separate
  // reply port lets a synchronous control call wait without stealing the
  // async result or blocking the worker that delivers it.
  async requestAsync(body: object): Promise<unknown> {
    if (this.closed) throw new Error("Native owner channel is closed");
    if (this.pending) throw new Error("Unsettled native command");
    const line = encodeCommand(body);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(), 30_000);
      this.pending = { resolve, reject, timer };
      try { this.port.postMessage({ line }); }
      catch { this.fail(); }
    });
  }

  request(body: object): unknown {
    if (this.closed) throw new Error("Native owner channel is closed");
    if (this.busy) throw new Error("Unexpected nested native command");
    this.busy = true;
    try {
      const deadline = performance.now() + 30_000;
      const line = encodeCommand(body);
      Atomics.store(this.signal, 0, 0);
      this.port.postMessage(line);
      // A previous notify can race the next request after the worker's
      // store. Only the current receipt flag makes the message readable.
      while (Atomics.load(this.signal, 0) === 0) {
        if (Atomics.wait(this.signal, 0, 0, deadline - performance.now()) === "timed-out") {
          throw new Error("Native owner timed out before its receipt");
        }
      }
      const reply = receiveMessageOnPort(this.port)?.message;
      if (typeof reply !== "string") throw new Error("Native owner closed before its receipt");
      return JSON.parse(reply);
    } catch (error) {
      this.fail();
      throw error;
    } finally { this.busy = false; }
  }

  private fail(): void {
    if (this.closed) return;
    this.child.kill("SIGKILL");
    void this.close();
    this.onFailure?.();
  }

  close(): Promise<void> {
    if (this.closed) return this.exited;
    this.closed = true;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error("Native owner closed before its receipt"));
      this.pending = undefined;
    }
    this.port.close();
    void this.worker.terminate();
    closeSync(this.input);
    closeSync(this.output);
    const timer = setTimeout(() => this.child.kill("SIGKILL"), 5_000).unref();
    void this.exited.then(() => clearTimeout(timer));
    return this.exited;
  }
}

// Embedded with the server bundle so package consumers need no separate script.
// The worker exchanges one complete frame at a time.
const fifoWorker = `
const { parentPort, workerData: { port, signal, input, output } } = require("node:worker_threads");
const { readSync, writeSync } = require("node:fs");
function transfer(bytes, writing) {
  for (let offset = 0; offset < bytes.length;) {
    const n = writing ? writeSync(input, bytes, offset, bytes.length - offset)
      : readSync(output, bytes, offset, bytes.length - offset, null);
    if (!n) throw new Error("Owner pipe closed");
    offset += n;
  }
}
port.on("message", request => {
  const sync = typeof request === "string";
  const replies = sync ? port : parentPort;
  try {
    transfer(Buffer.from(sync ? request : request.line), true);
    const header = Buffer.allocUnsafe(4);
    transfer(header, false);
    const body = Buffer.allocUnsafe(header.readUInt32BE());
    transfer(body, false);
    replies.postMessage(body.toString("utf8"));
  } catch {
    replies.postMessage(null);
  } finally {
    if (sync) {
      Atomics.store(signal, 0, 1);
      Atomics.notify(signal, 0);
    }
  }
});
`;
