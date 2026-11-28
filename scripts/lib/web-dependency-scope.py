"""Compare the parts of a pnpm v9 lockfile that are not exclusive to the web app."""
import json
import posixpath
import re
import subprocess
import sys

import yaml


WEB = "apps/web"
GROUPS = {"dependencies", "devDependencies", "optionalDependencies"}


def blob(commit, path):
    entry = subprocess.check_output(["git", "ls-tree", commit, "--", path])
    if not entry.startswith(b"100644 blob "):
        raise ValueError("Expected a regular tracked file")
    return subprocess.check_output(["git", "show", f"{commit}:{path}"])


def reachable(lock, roots):
    """Follow installed dependency edges, including optional, peer variant and alias refs."""
    snapshots = set()
    packages = set()
    workspaces = set()
    pending = []

    def add(name, ref):
        # Aliases already carry the real package name in their resolved reference.
        key = f"{name}@{ref}"
        if key not in lock["snapshots"]:
            key = ref
        if key not in snapshots:
            snapshots.add(key)
            pending.append(key)

    work = list(roots)
    while work:
        importer = work.pop()
        if importer in workspaces:
            continue
        workspaces.add(importer)
        groups = lock["importers"][importer]
        if groups.keys() - GROUPS:
            raise ValueError("Unknown importer dependency fields")
        for deps in groups.values():
            for name, dep in deps.items():
                ref = dep["version"]
                if ref.startswith("link:"):
                    work.append(posixpath.normpath(posixpath.join(importer, ref[5:])))
                else:
                    add(name, ref)

    while pending:
        key = pending.pop()
        record = lock["snapshots"][key]
        if record.keys() - {"dependencies", "optionalDependencies", "optional", "transitivePeerDependencies"}:
            raise ValueError("Unknown snapshot dependency fields")
        package = key.split("(", 1)[0]
        if not re.fullmatch(r"(?:@[^/@]+/)?[^/@]+@\d+\.\d+\.\d+[.\w+-]*", package):
            raise ValueError("Unsupported registry reference")
        if package not in lock["packages"]:
            raise ValueError("Missing package metadata")
        packages.add(package)
        for group in ("dependencies", "optionalDependencies"):
            for name, ref in record.get(group, {}).items():
                add(name, ref)
    return {"importers": workspaces, "packages": packages, "snapshots": snapshots}


def protected_inputs(commit):
    manifest = json.loads(blob(commit, f"{WEB}/package.json"))
    lock = yaml.load(blob(commit, "pnpm-lock.yaml"), Loader=yaml.CSafeLoader)
    if lock.keys() - {"lockfileVersion", "settings", "overrides", "patchedDependencies",
                      "importers", "packages", "snapshots"} or lock["lockfileVersion"] != "9.0":
        raise ValueError("Unsupported lockfile version")

    importer = lock["importers"][WEB]
    for group in GROUPS:
        specs = {name: dep["specifier"] for name, dep in importer.get(group, {}).items()}
        if specs != manifest.pop(group, {}):
            raise ValueError("Web manifest and importer disagree")

    web = reachable(lock, [WEB])
    protected = reachable(lock, lock["importers"].keys() - {WEB})
    if WEB in protected["importers"]:
        raise ValueError("Another workspace consumes the web package")
    # Keep shared and unreferenced records, including integrity data and global settings.
    for table in web:
        for key in web[table] - protected[table]:
            del lock[table][key]
    return json.dumps([manifest, lock], sort_keys=True)


if __name__ == "__main__":
    base, head = sys.argv[1:]
    sys.exit(0 if protected_inputs(base) == protected_inputs(head) else 1)
