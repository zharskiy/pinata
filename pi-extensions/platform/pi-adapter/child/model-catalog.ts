import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type AvailableModel, type ModelResolution, modelChoiceOf, modelRefOf } from "../types/model.ts";
import { type CatalogModel, resolveModel as matchCatalog } from "./model-resolver.ts";

type PiModel = NonNullable<ExtensionContext["model"]>;

const providerAuth = (ctx: ExtensionContext) => {
  const authByProvider = new Map<string, boolean>();

  return (model: PiModel) => {
    const known = authByProvider.get(model.provider);

    if (known !== undefined) {
      return known;
    }

    const configured = ctx.modelRegistry.hasConfiguredAuth(model);

    authByProvider.set(model.provider, configured);

    return configured;
  };
};

const enabledScope = (ctx: ExtensionContext) => {
  if (ctx.scopedModels.length === 0) {
    return () => true;
  }

  const enabledRefs = new Set(ctx.scopedModels.map((scoped) => modelRefOf(scoped.model)));

  return (model: PiModel) => enabledRefs.has(modelRefOf(model));
};

export const availableModels = (ctx: ExtensionContext): AvailableModel[] => {
  const hasAuth = providerAuth(ctx);
  const isEnabled = enabledScope(ctx);

  return ctx.modelRegistry
    .getAll()
    .filter((model) => hasAuth(model) && isEnabled(model))
    .map((model) => ({ ...modelChoiceOf(model), thinking: getSupportedThinkingLevels(model) }))
    .sort((left, right) => left.ref.localeCompare(right.ref));
};

const catalogOf = (ctx: ExtensionContext) => {
  const models = ctx.modelRegistry.getAll();
  const hasAuth = providerAuth(ctx);
  const isEnabled = enabledScope(ctx);

  const catalog = models.map(
    (model): CatalogModel => ({
      provider: model.provider,
      id: model.id,
      name: model.name,
      contextWindow: model.contextWindow,
      cost: { input: model.cost.input, output: model.cost.output },
      authenticated: hasAuth(model),
      enabled: isEnabled(model),
    }),
  );

  return { models, catalog };
};

export const resolveFromCatalog = (
  ctx: ExtensionContext,
  request: string | undefined,
  defaultProvider: string | undefined,
): { resolution: ModelResolution; model?: PiModel } => {
  if (!request) {
    if (!ctx.model) {
      return {
        resolution: { kind: "invalid", request: "inherit", error: "the main session has no model selected" },
      };
    }

    return {
      resolution: { kind: "resolved", request: "inherit", model: modelChoiceOf(ctx.model) },
      model: ctx.model,
    };
  }

  const { models, catalog } = catalogOf(ctx);
  const resolution = matchCatalog(request, catalog, {
    sessionProvider: ctx.model?.provider,
    defaultProvider,
  });

  if (resolution.kind !== "resolved") {
    return { resolution };
  }

  const model = models.find((candidate) => modelRefOf(candidate) === resolution.model.ref);

  return { resolution, model };
};

export const resolutionFailure = (resolution: ModelResolution) => {
  if (resolution.kind === "invalid") {
    return resolution.error;
  }

  return `model "${resolution.request}" is ${resolution.kind}; use an exact provider/id`;
};
