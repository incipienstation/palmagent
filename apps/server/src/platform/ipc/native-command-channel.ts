import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, rmSync } from "node:fs";
import { MessageChannel, receiveMessageOnPort, Worker, type MessagePort } from "node:worker_threads";
import { toUSVString } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Blocking owner calls preserve synchronous transaction and callback ordering in the API.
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

  constructor(binary: string, args: string[], lease: number, private readonly onFailure?: () => void) {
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
      this.child = spawned = spawn(binary, args, { stdio: [childInput, childOutput, "inherit", lease], env: {} });
      this.exited = new Promise(resolve => this.child.once("close", () => resolve()));
      this.child.once("close", () => this.fail());
      this.child.on("error", () => this.fail());
      // A blocking FIFO on the main thread cannot enforce a receipt deadline.
      // Let the kernel wake the worker, and wait once for the whole reply frame.
      const { port1, port2 } = new MessageChannel();
      this.port = port1;
      this.worker = new Worker(fifoWorker, { eval: true, execArgv: [], transferList: [port2],
        workerData: { port: port2, signal: this.signal, input: this.input, output: this.output } });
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

  request(body: object, project?: (input: unknown) => object): unknown {
    if (this.closed) throw new Error("Native Task owner channel is closed");
    if (this.busy) throw new Error("Unexpected nested Task command during projection");
    this.busy = true;
    let renderingFailed = false, renderingError: unknown;
    try {
      const deadline = performance.now() + 30_000;
      let message = body;
      for (;;) {
        const line = JSON.stringify(message, (_key, value) => typeof value === "string" ? toUSVString(value) : value) + "\n";
        Atomics.store(this.signal, 0, 0);
        this.port.postMessage(line);
        if (Atomics.wait(this.signal, 0, 0, deadline - performance.now()) === "timed-out") {
          throw new Error("Native Task owner timed out before its receipt");
        }
        const reply = receiveMessageOnPort(this.port)?.message;
        if (typeof reply !== "string") throw new Error("Native Task owner closed before its receipt");
        const frame = JSON.parse(reply);
        if (!Object.hasOwn(frame, "project")) {
          if (renderingFailed) throw renderingError;
          return frame;
        }
        let projection: object;
        try {
          if (!project) throw new Error("Unexpected projection request");
          projection = project(frame.project);
        } catch (error) {
          renderingFailed = true;
          renderingError = error;
          projection = { failed: true };
        }
        message = projection;
      }
    } catch (error) {
      if (renderingFailed && error === renderingError) throw error;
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
// The peer has exactly one request outstanding, including projection callbacks.
const fifoWorker = `
const { workerData: { port, signal, input, output } } = require("node:worker_threads");
const { readSync, writeSync } = require("node:fs");
function transfer(bytes, writing) {
  for (let offset = 0; offset < bytes.length;) {
    const n = writing ? writeSync(input, bytes, offset, bytes.length - offset)
      : readSync(output, bytes, offset, bytes.length - offset, null);
    if (!n) throw new Error("Owner pipe closed");
    offset += n;
  }
}
port.on("message", line => {
  try {
    transfer(Buffer.from(line), true);
    const header = Buffer.allocUnsafe(4);
    transfer(header, false);
    const body = Buffer.allocUnsafe(header.readUInt32BE());
    transfer(body, false);
    port.postMessage(body.toString("utf8"));
  } catch {
    port.postMessage(null);
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
`;
