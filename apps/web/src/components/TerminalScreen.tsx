import { Pending } from "@/shared/ui/spinner";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { TERMINAL_POLICY, terminalSize } from "@palmagent/shared/terminals";
import { type TouchEvent as ReactTouchEvent, useEffect, useRef, useState } from "react";
import type { Terminal } from "@xterm/xterm";
import type { TerminalFrame, TerminalInput } from "@palmagent/shared/terminals";
import { terminalInputChunks } from "@palmagent/shared/terminals";
import { useTerminalOperations } from "../hooks/remote-operations";
import { ButtonGroup } from "@/shared/ui/button-group";
import { cn } from "@/shared/lib/utils";
import { Button, IconButton } from "@/shared/ui/button";
import { Minus, Plus } from "lucide-react";
import "@xterm/xterm/css/xterm.css";

const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 24;

export function TerminalScreen({ id, initialCwd, readOnly, onEnableInput }: { id: string; initialCwd: string; readOnly: boolean; onEnableInput: () => void }) {
  const terminalOperations = useTerminalOperations();
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<(data: string) => void>(() => {});
  const termRef = useRef<Terminal | undefined>(undefined);
  const readOnlyRef = useRef(readOnly);
  const changeMode = useRef<(value: boolean) => void>(() => {});
  const claim = useRef<() => void>(() => {});
  const reflow = useRef<() => void>(() => {});
  const [state, setState] = useState("Connecting…");
  const [notice, setNotice] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [writable, setWritable] = useState(false);
  const [connected, setConnected] = useState(false);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const fontSizeRef = useRef(DEFAULT_FONT_SIZE);
  const pinchRef = useRef<{ distance: number; fontSize: number } | undefined>(undefined);
  const changeFontSize = (value: number) => {
    const next = Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, value));
    if (next === fontSizeRef.current) return;
    fontSizeRef.current = next;
    setFontSize(next);
    const term = termRef.current;
    if (term) {
      term.options.fontSize = next;
      requestAnimationFrame(reflow.current);
    }
  };
  const touchDistance = (touches: ReactTouchEvent<HTMLDivElement>["touches"]) => {
    const first = touches.item(0), second = touches.item(1);
    return first && second ? Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY) : 0;
  };
  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) {
      const distance = touchDistance(event.touches);
      pinchRef.current = distance ? { distance, fontSize: fontSizeRef.current } : undefined;
    } else pinchRef.current = undefined;
  };
  const handleTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 2) { pinchRef.current = undefined; return; }
    const pinch = pinchRef.current;
    if (!pinch) return;
    const scale = touchDistance(event.touches) / pinch.distance;
    if (scale > 0) changeFontSize(Math.round(pinch.fontSize * scale));
  };
  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length < 2) pinchRef.current = undefined;
  };
  const handleTouchCancel = () => { pinchRef.current = undefined; };
  useEffect(() => {
    if (readOnlyRef.current === readOnly) return;
    readOnlyRef.current = readOnly;
    changeMode.current(readOnly);
  }, [readOnly]);
  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | undefined;
    let term: Terminal | undefined;
    let observer: ResizeObserver | undefined;
    let themeObserver: MutationObserver | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let claimTimeout: ReturnType<typeof setTimeout> | undefined;
    let epoch = 0, controls = false, attempts = 0, ended = false, connection = 0, hasSnapshot = false;
    const transmit = (value: TerminalInput) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value)); };
    const write = (data: string) => { if (controls && !readOnlyRef.current) for (const chunk of terminalInputChunks(data)) transmit({ type: "input", epoch, data: chunk }); };
    input.current = write;
    const requestInput = (ifAvailable = false) => {
      if (socket?.readyState !== WebSocket.OPEN || ended) return;
      setClaiming(true);
      transmit(ifAvailable ? { type: "claim-control", ifAvailable: true } : { type: "claim-control" });
      clearTimeout(claimTimeout);
      claimTimeout = setTimeout(() => { setClaiming(false); setNotice("Input could not be enabled. Try again."); }, 5000);
    };
    claim.current = () => requestInput();
    changeMode.current = value => {
      if (!value) { requestInput(); return; }
      controls = false; setWritable(false); setClaiming(false); clearTimeout(claimTimeout);
      if (term) { term.options.disableStdin = true; term.blur(); }
      setNotice(""); transmit({ type: "release-control" });
    };
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (disposed || !container.current) return;
      term = new Terminal({ cursorBlink: true, fontSize: fontSizeRef.current, scrollback: TERMINAL_POLICY.scrollback, disableStdin: true, allowProposedApi: true, screenReaderMode: true });
      termRef.current = term;
      const fit = new FitAddon(); term.loadAddon(fit); term.open(container.current);
      const theme = () => {
        if (!term || !container.current) return;
        const style = getComputedStyle(container.current);
        // Canvas resolves CSS Color 4 tokens to the sRGB values xterm accepts.
        const canvas = document.createElement("canvas").getContext("2d")!;
        const color = (value: string) => {
          canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1);
          const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
          return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
        };
        term.options.theme = {
          background: color(style.backgroundColor), foreground: color(style.color), cursor: color(style.color),
          scrollbarSliderBackground: color(style.getPropertyValue("--scrollbar-thumb")),
          scrollbarSliderHoverBackground: color(style.getPropertyValue("--muted-foreground")),
          scrollbarSliderActiveBackground: color(style.color),
        };
      };
      theme(); themeObserver = new MutationObserver(theme); themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
      // The host answers terminal queries, including when detached. Browser rendering
      // must not send duplicate query replies through the user input channel.
      for (const prefix of ["", "?", ">", "="]) {
        for (const final of ["c", "n"]) term.parser.registerCsiHandler({ prefix, final }, () => true);
      }
      term.parser.registerCsiHandler({ final: "t" }, () => true);
      term.parser.registerDcsHandler({ intermediates: "$", final: "q" }, () => true);
      for (const ident of [4, 10, 11, 12, 52]) term.parser.registerOscHandler(ident, () => true);
      term.onData(write);
      const resize = () => {
        if (!term || !hasSnapshot || !container.current?.clientWidth || !container.current.clientHeight) return;
        fit.fit();
        if (controls) transmit({ type: "resize", epoch, ...terminalSize(term.cols, term.rows) });
      };
      reflow.current = resize;
      observer = new ResizeObserver(resize); observer.observe(container.current);
      async function connect() {
        if (disposed || ended) return;
        const version = ++connection;
        let initialControl = true;
        controls = false; setConnected(false); setWritable(false); setClaiming(false); clearTimeout(claimTimeout); setNotice(""); setState(attempts ? "Reconnecting… Input is paused." : "Connecting…");
        if (term) term.options.disableStdin = true;
        try {
          const ticket = await terminalOperations.ticket(id);
          if (disposed) return;
          const url = new URL("/api/terminals/" + encodeURIComponent(id) + "/stream", location.href);
          url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
          socket = new WebSocket(url);
          let frames = Promise.resolve();
          socket.onopen = () => socket?.send(JSON.stringify({ type: "attach", ...ticket }));
          socket.onmessage = event => {
            frames = frames.then(async () => {
              if (!term || disposed || version !== connection || socket?.readyState !== WebSocket.OPEN) return;
              const frame = JSON.parse(event.data) as TerminalFrame;
              if (frame.type === "snapshot") {
                attempts = 0; term.reset(); term.resize(frame.cols, frame.rows);
                await new Promise<void>(resolve => term!.write(frame.data, resolve));
                if (disposed || version !== connection || socket?.readyState !== WebSocket.OPEN) return;
                hasSnapshot = true; resize();
                transmit({ type: "ack", seq: frame.seq }); setConnected(true);
                setState("Connected");
              } else if (frame.type === "output") {
                await new Promise<void>(resolve => term!.write(frame.data, resolve));
                transmit({ type: "ack", seq: frame.seq });
              }
              else if (frame.type === "resize") { term.resize(frame.cols, frame.rows); if (!controls) resize(); transmit({ type: "ack", seq: frame.seq }); }
              else if (frame.type === "control") {
                const lostInput = controls && !frame.writable;
                epoch = frame.epoch; controls = frame.writable && !readOnlyRef.current; term.options.disableStdin = !controls;
                clearTimeout(claimTimeout); setClaiming(false); setWritable(controls); setState("Connected");
                setNotice(controls || readOnlyRef.current ? "" : lostInput ? "Input moved to another screen" : frame.available === false ? "In use on another screen" : "Viewing terminal output");
                if (controls) resize();
                // Never reopen the keyboard or reclaim after another screen takes over.
                if (initialControl) {
                  initialControl = false;
                  // Older persistent hosts omit availability; explicit claims still work.
                  if (frame.available === true && !readOnlyRef.current) requestInput(true);
                }
              } else if (frame.type === "exit") { ended = true; controls = false; setConnected(false); setWritable(false); term.options.disableStdin = true; setState("Shell exited"); socket?.close(); }
            }).catch(() => { if (version === connection) socket?.close(); });
          };
          socket.onclose = () => {
            controls = false;
            if (disposed || ended) return;
            setConnected(false); setWritable(false); if (term) term.options.disableStdin = true;
            setClaiming(false); clearTimeout(claimTimeout); setNotice("");
            setState("Disconnected · Input is paused");
            retry = setTimeout(() => void connect(), Math.min(10_000, 1000 * 2 ** attempts++));
          };
          socket.onerror = () => socket?.close();
        } catch {
          if (disposed) return;
          setState("Unable to connect · Retrying");
          retry = setTimeout(() => void connect(), 5000);
        }
      }
      void connect();
    })();
    return () => {
      disposed = true; clearTimeout(retry); clearTimeout(claimTimeout); observer?.disconnect(); themeObserver?.disconnect();
      socket?.close(); term?.dispose(); termRef.current = undefined; input.current = () => {};
      claim.current = () => {}; changeMode.current = () => {}; reflow.current = () => {};
    };
  }, [id]);
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <p role="status" className={cn("px-3 py-1 text-xs text-muted-foreground", connected && "sr-only")} title={"Started in " + initialCwd}>{!connected && state !== "Shell exited" ? <Pending>{state}</Pending> : readOnly && connected ? "Read-only" : state} · {initialCwd.split(/[\\/]/).filter(Boolean).at(-1) || initialCwd}</p>
    {connected && !writable && <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-1">
      <p role="status" className="text-xs text-muted-foreground">{readOnly ? "Viewing terminal output" : notice}</p>
      <Button variant="outline" size="sm" disabled={claiming} onClick={() => { termRef.current?.focus(); if (readOnly) onEnableInput(); else claim.current(); }}>{claiming ? <Pending>Enabling input…</Pending> : "Type here"}</Button>
    </div>}
    <div
      ref={container}
      data-testid="terminal-screen"
      className="m-2 min-h-0 min-w-0 flex-1 touch-pan-y overflow-hidden overscroll-contain bg-background text-foreground"
      onTouchStartCapture={handleTouchStart}
      onTouchMoveCapture={handleTouchMove}
      onTouchEndCapture={handleTouchEnd}
      onTouchCancelCapture={handleTouchCancel}
    />
    <ScrollArea orientation="horizontal" className="shrink-0" contentClassName="flex w-max min-w-full flex-col gap-1.5 px-2 pt-1 pb-[calc(8px+var(--safe-bottom))]" viewportProps={{ "aria-label": "Terminal keys", tabIndex: 0 }}>
      {[
        [
          { name: "Common keys", keys: [["Ctrl+C", "\x03"], ["Esc", "\x1b"], ["Tab", "\t"], ["Enter", "\r"]] },
          { name: "Arrow keys", keys: [["↑", "\x1b[A", "Arrow up"], ["↓", "\x1b[B", "Arrow down"], ["←", "\x1b[D", "Arrow left"], ["→", "\x1b[C", "Arrow right"]] },
        ],
        [
          { name: "Navigation keys", keys: [["⇧ Tab", "\x1b[Z", "Shift+Tab"], ["Home", "\x1b[H"], ["End", "\x1b[F"], ["PgUp", "\x1b[5~", "Page up"], ["PgDn", "\x1b[6~", "Page down"]] },
          { name: "Control keys", keys: [["Ctrl+A", "\x01"], ["Ctrl+E", "\x05"], ["Ctrl+U", "\x15"], ["Ctrl+K", "\x0b"], ["Ctrl+L", "\x0c"], ["Ctrl+R", "\x12"], ["Ctrl+W", "\x17"], ["Ctrl+Z", "\x1a"]] },
        ],
      ].map((groups, row) => <div key={row} className="flex gap-2">
        {groups.map(group => <ButtonGroup key={group.name} aria-label={group.name} className="shrink-0">
          {group.keys.map(([label, data, name]) => <Button key={label} variant="outline" className="min-w-10 shrink-0" aria-label={name ?? label} disabled={!writable} onPointerDown={event => event.preventDefault()} onClick={() => { input.current(data); termRef.current?.focus(); }}>{label}</Button>)}
        </ButtonGroup>)}
        {row === 0 && (
      <ButtonGroup aria-label="Terminal zoom" className="shrink-0">
        <IconButton variant="outline" size="default" shape="control" aria-label="Zoom out" disabled={fontSize <= MIN_FONT_SIZE} onClick={() => changeFontSize(fontSize - 1)}><Minus /></IconButton>
        <IconButton variant="outline" size="default" shape="control" aria-label="Reset terminal zoom" title="Reset terminal zoom" onClick={() => changeFontSize(DEFAULT_FONT_SIZE)}><span className="text-xs tabular-nums">{fontSize}px</span></IconButton>
        <IconButton variant="outline" size="default" shape="control" aria-label="Zoom in" disabled={fontSize >= MAX_FONT_SIZE} onClick={() => changeFontSize(fontSize + 1)}><Plus /></IconButton>
      </ButtonGroup>
        )}
      </div>)}
    </ScrollArea>
  </div>;
}
