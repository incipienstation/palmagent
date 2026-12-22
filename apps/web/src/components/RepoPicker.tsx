import { BackButton } from "@/design-system/patterns/BackButton";
import { Feedback } from "@/design-system/patterns/Feedback";
import { Icon, Inline, Stack, Text } from "@/design-system/primitives/layout";
import { Item } from "@/design-system/primitives/Item";
import { Pending } from "@/components/ui/spinner";
import { useRequestScope } from "../hooks/request-scope";
import { useBackLayer } from "../hooks/useBackLayer";
import { registerRepo, removeRepo as removeRegisteredRepo, useRepoMutations } from "../repo-mutations";
import { ViewState } from "@/design-system/patterns/ViewState";
import { readUpdateSnapshot, useUpdateState } from "../update-state";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DiscoveredRepo, FsListResponse, Repo, ValidateRepoPathResponse } from "@palmagent/shared";
import { type LucideIcon, ArrowUp, Ellipsis, Folder, FolderSearch, GitBranch, Keyboard, RefreshCw, Trash2 } from "lucide-react";

import { Button, IconButton } from "@/components/ui/button";
import { SearchPicker } from "@/design-system/patterns/Picker";
import { OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { RemoveSpaceDialog } from "./RemoveSpaceDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/ui/field";
import { ApiError } from "../api";
import { useRepositoryBrowserOperations } from "../hooks/remote-operations";

// Mobile-first "Add Space" picker (bottom drawer). Tap-first by design: the
// drawer opens keyboard-down showing discovered repos (zero typing for the
// common case), search is fuzzy so typos still match, out-of-root paths are
// reached by tap navigation (Browse), and manual path entry is the last
// resort — pre-validated live, with "did you mean" chips on failure.

type Mode = "search" | "browse" | "manual";

interface Props {
  open: boolean;
  repos: Repo[]; // registered repos — flags rows as added, enables remove
  onClose: () => void;
  onRegistered: (repo: Repo) => void;
  onChanged: () => void; // the registered set changed some other way (remove)
}

function errMsg(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : String(e);
}

// Substring matches score by position; otherwise an in-order subsequence match
// scores by spread. Lower = better, Infinity = no match.
function fuzzyScore(q: string, hay: string): number {
  const h = hay.toLowerCase();
  const idx = h.indexOf(q);
  if (idx >= 0) return idx;
  let last = -1;
  let gaps = 0;
  for (const ch of q) {
    const at = h.indexOf(ch, last + 1);
    if (at < 0) return Infinity;
    if (last >= 0) gaps += at - last - 1;
    last = at;
  }
  return 1000 + gaps;
}

// Display-only home abbreviation (server paths are linux or mac shaped).
function tilde(p: string): string {
  return p.replace(/^\/(home|Users)\/[^/]+/, "~");
}

// Put the ellipsis before the visible suffix. Isolate the path so ~/ stays at the start.
function PathText({ children }: { children: ReactNode }) {
  return <Text variant="note" tone="muted" lines={1} dir="rtl" className="text-left font-mono">
    <bdi dir="ltr">{children}</bdi>
  </Text>;
}

function Row(props: {
  icon: LucideIcon;
  title: ReactNode;
  sub?: ReactNode;
  connected?: boolean;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  trailing?: ReactNode;
}) {
  return <Inline gap="related" density="comfortable">
    <OptionItem start={<Icon icon={props.icon} tone="muted" />} label={props.title} labelLines={2}
      description={props.sub && <PathText>{props.sub}</PathText>}
      status={props.connected ? <Text variant="caption" tone="success">Connected</Text> : undefined}
      selected={props.selected} disabled={props.disabled} onSelect={props.onPress} />
    {props.trailing}
  </Inline>;
}

function SpaceActions({ repo, onRequestRemove }: {
  repo: Repo;
  onRequestRemove: (repo: Repo, trigger: HTMLButtonElement) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const openingConfirmation = useRef(false);
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <IconButton ref={trigger} aria-label={`Actions for ${repo.name}`}><Ellipsis /></IconButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent onCloseAutoFocus={event => {
      if (openingConfirmation.current) event.preventDefault();
      openingConfirmation.current = false;
    }}>
      <DropdownMenuGroup>
        <DropdownMenuItem variant="destructive" onSelect={() => {
          if (!trigger.current) return;
          openingConfirmation.current = true;
          onRequestRemove(repo, trigger.current);
        }}>
          <Trash2 />Remove Space
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function RepoPicker({ open, repos, onClose, onRegistered, onChanged }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const actionTrigger = useRef<HTMLButtonElement | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Repo | null>(null);
  const browser = useRepositoryBrowserOperations();
  const restoring = useRef(open && readUpdateSnapshot("picker:mode") !== undefined);
  const [mode, setMode] = useUpdateState<Mode>(`picker:mode`, "search");
  const [query, setQuery] = useUpdateState(`picker:query`, "");
  const [discovered, setDiscovered] = useState<DiscoveredRepo[] | null>(null);
  const [scanError, setScanError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [browseTrail, setBrowseTrail] = useUpdateState<FsListResponse[]>("picker:browse-trail", []);
  const [browsing, setBrowsing] = useState(false);
  const [browseFailure, setBrowseFailure] = useState<{ path?: string; message: string }>();
  const browseRequest = useRequestScope(open);
  const discoveryRequest = useRequestScope(open);
  const [browse, setBrowse] = useUpdateState<FsListResponse | null>("picker:browse", null);
  const [manualPath, setManualPath] = useUpdateState(`picker:manualPath`, "");
  const [validation, setValidation] = useUpdateState<ValidateRepoPathResponse | null>("picker:validation", null);
  const [validating, setValidating] = useState(false);
  const validationRequest = useRequestScope(open);
  const [selectionReady, setSelectionReady] = useUpdateState("picker:selection-ready", true);
  // branch is unset for a plain folder (no git) — registered/run in place.
  const [picked, setPicked] = useUpdateState<{ path: string; name: string; branch?: string } | null>(`picker:picked`, null);
  const selectionRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (picked) selectionRef.current?.scrollIntoView({ block: "nearest" });
  }, [picked?.path]);
  const mutations = useRepoMutations();
  const busy = mutations.registering.size > 0;
  const [error, setError] = useState("");
  const debounceRef = useRef<number | undefined>(undefined);
  const backToSearch = () => { browseRequest.cancel(); setBrowsing(false); setBrowseFailure(undefined); setMode("search"); setBrowseTrail([]); };
  useBackLayer(open && mode !== "search", backToSearch, 150);
  useBackLayer(open && mode === "browse" && browseTrail.length > 0, () => {
    browseRequest.cancel(); setBrowsing(false); setBrowseFailure(undefined);
    setBrowse(browseTrail.at(-1)!);
    setBrowseTrail(browseTrail.slice(0, -1));
  }, 160);
  useEffect(() => () => window.clearTimeout(debounceRef.current), [open]);

  const [baseRef, setBaseRef] = useState("");
  useEffect(() => { setBaseRef(""); }, [picked?.path]);

  const registeredByPath = useMemo(() => new Map(repos.map((r) => [r.path, r])), [repos]);

  // Search roots can change from another device or the CLI. Always fetch the
  // current scan rather than offering persisted results from old settings.
  useEffect(() => {
    if (!open) return;
    setBrowsing(false); setBrowseFailure(undefined); setValidating(false);
    if (!restoring.current) {
      setSelectionReady(true);
      setMode("search"); setBrowseTrail([]); setQuery(""); setPicked(null);
      setValidation(null); setManualPath(""); setError("");
    }
    if (restoring.current && !selectionReady && manualPath.trim()) void pickPath(manualPath);
    restoring.current = false;
    setScanError("");
    setDiscovered(null);
    void refresh(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function refresh(force: boolean) {
    if (!open) return;
    const request = discoveryRequest.begin();
    setScanning(true);
    try {
      const out = await browser.discover(force, request.signal);
      if (request.isCurrent()) {
        setScanError("");
        setDiscovered(out.repos);
      }
    } catch (e) {
      if (request.isCurrent()) setScanError(errMsg(e));
    } finally {
      if (request.isCurrent()) setScanning(false);
    }
  }

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!discovered) return [];
    if (!q) return discovered;
    return discovered
      .map((r) => ({ r, s: Math.min(fuzzyScore(q, r.name), fuzzyScore(q, r.path)) }))
      .filter((x) => x.s !== Infinity)
      .sort((a, b) => a.s - b.s || b.r.lastActivityAt - a.r.lastActivityAt)
      .map((x) => x.r);
  }, [discovered, query]);

  // Browse/manual selections go through server validation; discovered rows are
  // already known-good so they confirm instantly. A non-git directory is still
  // pickable — it registers as a plain folder (tasks run in place).
  async function pickPath(path: string) {
    window.clearTimeout(debounceRef.current);
    browseRequest.cancel();
    setBrowsing(false);
    setBrowseFailure(undefined);
    setError("");
    const request = validationRequest.begin();
    setValidating(true); setSelectionReady(false);
    setValidation(null);
    try {
      const v = await browser.validatePath(path, request.signal);
      if (!request.isCurrent()) return;
      setSelectionReady(v.isDir);
      setValidation(v);
      if (v.isGit && v.root) {
        setPicked({ path: v.root, name: v.root.split("/").pop() ?? v.root, branch: v.branch ?? "HEAD" });
      } else if (v.isDir) {
        setPicked({ path: v.resolved, name: v.resolved.split("/").pop() ?? v.resolved });
      }
    } catch (e) {
      if (request.isCurrent()) setError(errMsg(e));
    } finally {
      if (request.isCurrent()) setValidating(false);
    }
  }

  function onManualChange(v: string) {
    setManualPath(v);
    validationRequest.cancel();
    setSelectionReady(false); setValidating(!!v.trim());
    setValidation(null);
    window.clearTimeout(debounceRef.current);
    if (!v.trim()) return;
    debounceRef.current = window.setTimeout(() => void pickPath(v), 350);
  }

  async function openBrowse(path?: string) {
    const request = browseRequest.begin();
    const previous = mode === "browse" ? browse : null;
    setMode("browse"); setBrowsing(true);
    if (!previous) setBrowse(null);
    if (browseFailure?.path !== path) setBrowseFailure(undefined);
    setError("");
    try {
      const next = await browser.listDirectory(path, request.signal);
      if (!request.isCurrent()) return;
      if (previous && previous.path !== next.path) setBrowseTrail(trail => [...trail, previous]);
      else if (!previous) setBrowseTrail([]);
      setBrowse(next);
      setBrowseFailure(undefined);
    } catch (e) {
      if (request.isCurrent()) setBrowseFailure({ path, message: errMsg(e) });
    } finally {
      if (request.isCurrent()) setBrowsing(false);
    }
  }

  async function register() {
    if (!picked || busy || validating || !selectionReady) return;
    setError("");
    try {
      const repo = await registerRepo(picked.path, picked.branch ? baseRef.trim() : undefined);
      if (repo) onRegistered(repo);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  async function removeRepo(repo: Repo) {
    if (mutations.removing.has(repo.id)) return;
    setError("");
    await removeRegisteredRepo(repo);
    onChanged();
  }

  const visible = results.filter(row => {
    const repo = registeredByPath.get(row.path);
    return !repo || !mutations.removed.has(repo.id);
  });
  return <SearchPicker open={open} onOpenChange={next => { if (!next) onClose(); }} size="panel"
    title="Add Space" closeRef={closeRef} listLabel="Folders"
    description="Connect a discovered folder, browse folders, or enter a path manually."
    leading={mode !== "search" && <BackButton aria-label="Back to Spaces" onClick={backToSearch} />}
    actions={mode === "search" && <IconButton onClick={() => void refresh(true)} pending={scanning && !!discovered && !scanError} disabled={scanning} aria-label="Rescan folders">
      <RefreshCw />
    </IconButton>}
    search={mode === "search" ? { label: "Search folders", placeholder: "Search folders…",
      clearLabel: "Clear folder search", value: query, onChange: setQuery } : undefined}
    results={{ loaded: discovered !== null, loading: scanning, loadingLabel: "Scanning folders…", error: scanError, onRetry: () => void refresh(true),
      empty: !visible.length && !error, emptyLabel: query.trim() ? "No folders match." : "No folders found." }}
    before={<>
      {mutations.removing.size > 0 && <Feedback state="pending" className="block px-4 py-2">Removing Space…</Feedback>}
      {[...mutations.registering].map(path => <Feedback key={path} state="pending" className="block break-all px-4 py-2">{tilde(path)} · Connecting…</Feedback>)}
      {error && <Feedback state="error" className="mx-4 my-2.5 w-auto">{error}</Feedback>}
    </>}
    after={<>
      {picked && <Stack gap="row" ref={selectionRef} className="px-4 pt-4">
        <Item as="div" inset={false} align="start" start={<Icon icon={picked.branch ? GitBranch : Folder} tone="muted" />}
          label={<Text weight="semibold" tone="strong">{picked.name}</Text>} labelLines={1}
          description={<PathText>{tilde(picked.path)}</PathText>}
          status={<Text role="status" tone={validating ? "muted" : selectionReady ? "success" : "warning"}>
            {validating ? <Pending>Checking selected path…</Pending> : !selectionReady ? "Choose a valid directory to continue." : picked.branch ? `✓ git repo · branch ${picked.branch}` : "✓ plain folder · tasks run in place"}
          </Text>} />
        {picked.branch && !registeredByPath.has(picked.path) &&
          <FormField id="register-base-branch" label="Base branch (optional)" disabled={busy || validating || !selectionReady}
            description="Starting point for isolated tasks and routines. Leave blank to detect the remote default, with a local fallback.">
            <Input value={baseRef} onChange={event => setBaseRef(event.target.value)}
              placeholder="Automatic" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          </FormField>}
      </Stack>}
      {removeTarget && <RemoveSpaceDialog repo={removeTarget} onClose={() => setRemoveTarget(null)}
        onConfirm={() => void removeRepo(removeTarget)} returnFocus={() => {
          const target = actionTrigger.current;
          return target?.isConnected ? target : closeRef.current;
        }} />}
    </>}
    footer={picked &&
      <Button onClick={() => void register()} pending={busy} disabled={validating || !selectionReady}>
        {busy ? "Connect Space" : registeredByPath.has(picked.path) ? "Open Space" : "Connect Space"}
      </Button>
    }>
    {mode === "search" && (
      <>
        {visible.map((r) => {
          const reg = registeredByPath.get(r.path);
          return (
            <Row
              key={r.path}
              icon={GitBranch}
              title={r.name}
              connected={!!reg}
              sub={tilde(r.path)}
              disabled={busy}
              selected={picked?.path === r.path}
              onPress={() => {
                window.clearTimeout(debounceRef.current);
                validationRequest.cancel(); setValidating(false); setSelectionReady(true);
                if (reg) { onRegistered(reg); return; }
                setError("");
                setValidation(null);
                setPicked({ path: r.path, name: r.name, branch: r.branch });
              }}
              trailing={reg && <SpaceActions repo={reg} onRequestRemove={(target, trigger) => {
                actionTrigger.current = trigger;
                setRemoveTarget(target);
              }} />}
            />
          );
        })}
        <Row icon={FolderSearch} title="Browse folders…" onPress={() => void openBrowse()} />
        <Row icon={Keyboard} title="Enter a path manually…" onPress={() => setMode("manual")} />
      </>
    )}

    {mode === "browse" && <ViewState compact label="Loading folders" pending={browsing} loaded={!!browse} hasRows={!!browse}
      refreshLabel="Opening folder" error={browseFailure?.message} retry={{ busy: browsing, onRetry: () => void openBrowse(browseFailure?.path) }} />}
    {mode === "browse" && browse && (
      <>
        <div className="px-4 pt-2.5 pb-1 font-mono text-xs break-all text-muted-foreground">
          {tilde(browse?.path ?? "")}
        </div>
        <OptionList label="Folders">
        {browse?.parent && <Row icon={ArrowUp} title="Up" onPress={() => void openBrowse(browse.parent)} />}
        {browse?.root && (
          <Row
            icon={GitBranch}
            title="Select this folder"
            sub={tilde(browse.root)}
            onPress={() => void pickPath(browse.root ?? "")}
          />
        )}
        {browse && !browse.root && (
          <Row
            icon={Folder}
            title="Select this folder"
            sub={`${tilde(browse.path)} · no git — tasks run in place`}
            onPress={() => void pickPath(browse.path)}
          />
        )}
        {browse?.entries.map((e) => (
          <Row
            key={e.path}
            icon={e.isGitRepo ? GitBranch : Folder}
            title={e.name}
            sub={e.isGitRepo ? "git repository · tap row to browse inside" : undefined}
            onPress={() => void openBrowse(e.path)}
            trailing={
              e.isGitRepo && (
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  aria-label={`Choose ${e.name} as Space`}
                  onClick={() => void pickPath(e.path)}
                >
                  Choose
                </Button>
              )
            }
          />
        ))}
        </OptionList>
        {browse && browse.entries.length === 0 && (
          <div className="px-6 py-12 text-center text-sm text-faint">No subfolders.</div>
        )}
      </>
    )}

    {mode === "manual" && (
      <Stack className="px-4 py-3">
        <FormField id="manual-path" label="Absolute path (or ~/…)"
          error={validation && !validation.isDir && <>
            {validation.exists ? "Not a directory" : "No such directory"} — {tilde(validation.resolved)}
          </>}
          description={<span role="status" className="block min-h-5">
            {validating ? <Pending>Checking…</Pending> : validation?.isDir && !validation.isGit ?
              <Text tone="warning">No git here — registers as a plain folder (tasks run in place)</Text> :
              validation?.isGit && validation.root && validation.root !== validation.resolved &&
                <Text tone="warning">Inside a repo — using its root {tilde(validation.root)}</Text>}
          </span>}>
          <Input className="font-mono" value={manualPath} onChange={e => onManualChange(e.target.value)}
            placeholder="~/code/my-repo" inputMode="text" enterKeyHint="done"
            autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus />
        </FormField>
        {validation && !validation.isDir && validation.suggestions.length > 0 && (
          <Inline wrap>
            <Text tone="muted">Did you mean?</Text>
            {validation.suggestions.map((s) => (
              <Button
                key={s}
                type="button"
                variant="outline"
                size="sm"
                shape="pill" className="max-w-full"
                onClick={() => {
                  setManualPath(s);
                  void pickPath(s);
                }}
              >
                <PathText>{tilde(s)}</PathText>
              </Button>
            ))}
          </Inline>
        )}
      </Stack>
    )}
  </SearchPicker>;
}
