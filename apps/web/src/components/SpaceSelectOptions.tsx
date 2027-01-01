import type { Repo } from "@palmagent/shared";
import { spaceQualifier } from "../space-context";
import { SelectItem } from "@/shared/ui/select";

export function spaceOption(repo: Repo, repos: Map<string, Repo>) {
  const qualifier = spaceQualifier(repo, repos);
  return { value: repo.id, text: qualifier ? repo.name + " · " + qualifier : repo.name,
    label: <>{repo.name}{qualifier && <span className="text-muted-foreground"> · {qualifier}</span>}</> };
}

export function SpaceSelectOptions({ repos, options = repos.values(), showBaseRef = false }: {
  repos: Map<string, Repo>;
  options?: Iterable<Repo>;
  showBaseRef?: boolean;
}) {
  return Array.from(options, repo => {
    const { text, label } = spaceOption(repo, repos);
    return <SelectItem key={repo.id} value={repo.id} textValue={text}>
      {label}
      {showBaseRef && <span className="text-muted-foreground"> ({repo.vcs === "none" ? "folder" : repo.defaultBaseRef})</span>}
    </SelectItem>;
  });
}
