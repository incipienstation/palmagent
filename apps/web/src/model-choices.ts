import type { AgentModelCatalog, ModelCatalogChoice } from "@palmagent/shared";

// Default delegates to the provider.
export const DEFAULT_OPTION = "default";

export interface AgentCatalog {
  source: AgentModelCatalog["source"];
  models: ModelCatalogChoice[];
  effortsByModel: Record<string, ModelCatalogChoice[]>;
}

export const defaultChoice = { value: DEFAULT_OPTION, label: DEFAULT_OPTION };

export function modelChoices(catalog: AgentCatalog, current?: string): ModelCatalogChoice[] {
  if (!current || catalog.models.some((model) => model.value === current)) return catalog.models;
  return [...catalog.models, { value: current, label: current }];
}

export function effortChoices(catalog: AgentCatalog, model: string, current?: string): ModelCatalogChoice[] {
  const choices = catalog.effortsByModel[model] ?? catalog.effortsByModel.default ?? [defaultChoice];
  if (!current || choices.some((effort) => effort.value === current)) return choices;
  return [...choices, { value: current, label: current }];
}
