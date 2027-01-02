import { Fragment } from "react";
import { Folder, GitBranch } from "lucide-react";
import { SettingsAction, SettingsCard, SettingsPanel } from "@/components/SettingsLayout";
import { SpaceSettingsEditor } from "@/components/SpaceSettingsEditor";
import { useRepos } from "@/hooks/useRepos";
import { Status } from "@/shared/ui/patterns/Feedback";
import { ViewState } from "@/shared/ui/patterns/ViewState";
import { Separator } from "@/shared/ui/separator";
import { spaceQualifier } from "@/space-context";

export function SpaceSettings() {
  const { repos, loaded, error, refresh, refreshing } = useRepos();
  const spaces = [...repos.values()];
  return <SettingsPanel aria-label="Registered Spaces">
    <ViewState hasRows={!!spaces.length} loaded={loaded} pending={refreshing} label="Loading Spaces"
      error={error} retry={{ busy: refreshing, onRetry: () => void refresh().catch(() => {}) }}
      empty={<Status>No Spaces registered.</Status>} />
    {spaces.length > 0 && <SettingsCard>{spaces.map((repo, index) => {
      const qualifier = spaceQualifier(repo, repos);
      return <Fragment key={repo.id}>
        {index > 0 && <Separator />}
        <SpaceSettingsEditor repo={repo}>
          <SettingsAction icon={repo.vcs === "none" ? Folder : GitBranch} detail={repo.defaultBaseRef}>
            {repo.name}
            {qualifier && <span className="block text-xs text-muted-foreground">{qualifier}</span>}
          </SettingsAction>
        </SpaceSettingsEditor>
      </Fragment>;
    })}</SettingsCard>}
  </SettingsPanel>;
}
