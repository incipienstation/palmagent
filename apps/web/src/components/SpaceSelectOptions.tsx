import type { Repo } from "@palmagent/shared";
import { spaceQualifier } from "../space-context";
import { SelectItem } from "./ui/select";

export function SpaceSelectOptions({ repos, options = repos.values(), showBaseRef = false }: {
  repos: Map<string, Repo>;
  options?: Iterable<Repo>;
  showBaseRef?: boolean;
}) {
  return Array.from(options, repo => {
    const qualifier = spaceQualifier(repo, repos);
    return <SelectItem key={repo.id} value={repo.id} textValue={[repo.name, qualifier].filter(Boolean).join(" · ")}>
      {repo.name}{qualifier && <span className="text-muted-foreground"> · {qualifier}</span>}
      {showBaseRef && <span className="text-muted-foreground"> ({repo.vcs === "none" ? "folder" : repo.defaultBaseRef})</span>}
    </SelectItem>;
  });
}
