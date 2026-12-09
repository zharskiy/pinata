import { Readable } from "node:stream";
import { errorMessage } from "../../shared/helpers/index.ts";
import { LauncherError, type TarContents, tarOf } from "../shared/index.ts";
import { type EngineClient, segment } from "./engine-client.ts";
import { repositoryOf, tagOf } from "./image-reference.ts";
import { LABELS } from "./labels.ts";
import type { BuildOptions, ImageInfo, ImageNode, ImageSummary } from "./types.ts";

interface EngineImage {
  Id: string;
  RepoDigests?: string[] | null;
}

interface ListedImage {
  Id: string;
  RepoTags?: string[] | null;
  Labels?: Record<string, string> | null;
  Created?: number;
}

interface TreeImage {
  Id: string;
  ParentId?: string;
  RepoTags?: string[] | null;
  RepoDigests?: string[] | null;
  Created?: number;
}

const NO_TAG = "<none>:<none>";

const NO_DIGEST = "<none>@<none>";

const BUILD_STEP = /^Step \d+\/\d+/;

const FROM_STEP = /^Step \d+\/\d+ : FROM /i;

const KEPT_OUTPUT_LINES = 30;

const CERTIFICATE_ERROR =
  /x509:|certificate verify failed|unable to get local issuer|self[- ]signed certificate|SSL certificate problem|certificate has expired|CERT_[A-Z_]+|UNABLE_TO_VERIFY_LEAF_SIGNATURE/i;

const DOWNLOAD_CERTIFICATE_HINT =
  "a proxy or CA on this network signs the downloads; set tls.extraCa to its CA";

const ENGINE_CERTIFICATE_HINT =
  "a proxy or CA on this network signs the registry and its CA is not declared in tls.extraCa; run pinata doctor, which prints the tls.extraCa line to add";

const repoDigests = (image: EngineImage) =>
  (image.RepoDigests ?? []).map((entry) => entry.slice(entry.indexOf("@") + 1));

const infoOf = (image: EngineImage): ImageInfo => ({
  id: image.Id,
  digest: repoDigests(image)[0] ?? image.Id,
});

const outputOf = (line: Record<string, unknown>) =>
  typeof line.stream === "string" ? line.stream.split("\n").filter((text) => text.trim() !== "") : [];

const buildOutput = (report: (step: string) => void) => {
  const kept: string[] = [];

  const take = (line: Record<string, unknown>) => {
    const step = typeof line.stream === "string" ? BUILD_STEP.exec(line.stream) : null;

    if (step !== null) {
      report(step[0]);
    }

    kept.push(...outputOf(line));

    kept.splice(0, Math.max(0, kept.length - KEPT_OUTPUT_LINES));
  };

  return { take, kept };
};

const certificateHint = (output: string[]) =>
  FROM_STEP.test(output.findLast((line) => BUILD_STEP.test(line)) ?? "")
    ? ENGINE_CERTIFICATE_HINT
    : DOWNLOAD_CERTIFICATE_HINT;

const buildFailure = (error: unknown, output: string[]) => {
  const message = errorMessage(error);
  const text = [message, ...output.map((line) => `  ${line.trimEnd()}`)].join("\n");
  const evidence = [message, ...output.filter((line) => !BUILD_STEP.test(line))].join("\n");
  const hint = CERTIFICATE_ERROR.test(evidence) ? certificateHint(output) : undefined;

  return new LauncherError(text, hint ?? (error instanceof LauncherError ? error.hint : undefined));
};

const pullFailure = (error: unknown) =>
  CERTIFICATE_ERROR.test(errorMessage(error))
    ? new LauncherError(errorMessage(error), ENGINE_CERTIFICATE_HINT)
    : error;

const missingImage = (reference: string, after: "pull" | "build") =>
  new LauncherError(`image ${reference} is missing after ${after}`);

export const createImageOperations = (client: EngineClient) => {
  const inspect = (reference: string) => client.inspect<EngineImage>(`/images/${segment(reference)}/json`);

  const pull = (reference: string) =>
    client.progress({
      method: "POST",
      path: "/images/create",
      query: { fromImage: repositoryOf(reference), tag: tagOf(reference) },
    });

  const resolveImage = async (reference: string) => {
    const image = await inspect(reference);

    return image === undefined ? undefined : infoOf(image);
  };

  const pullImage = async (reference: string) => {
    const present = await inspect(reference);

    if (present !== undefined) {
      return infoOf(present);
    }

    await pull(reference).catch((error: unknown) => Promise.reject(pullFailure(error)));

    const pulled = await inspect(reference);

    if (pulled === undefined) {
      throw missingImage(reference, "pull");
    }

    return infoOf(pulled);
  };

  const buildQuery = (tag: string, { args = {}, labels = {}, pull = false }: BuildOptions) => ({
    t: tag,
    rm: true,
    forcerm: true,
    ...(pull ? { pull: 1 } : {}),
    labels: JSON.stringify({ ...labels, [LABELS.managed]: "true" }),
    ...(Object.keys(args).length === 0 ? {} : { buildargs: JSON.stringify(args) }),
  });

  const buildImage = async (context: TarContents, tag: string, options: BuildOptions = {}) => {
    const output = buildOutput(options.progress ?? (() => undefined));

    await client
      .progress(
        {
          method: "POST",
          path: "/build",
          query: buildQuery(tag, options),
          stream: Readable.from([tarOf(context)]),
          contentType: "application/x-tar",
          signal: options.signal,
        },
        output.take,
      )
      .catch((error: unknown) => Promise.reject(buildFailure(error, output.kept)));

    const built = await inspect(tag);

    if (built === undefined) {
      throw missingImage(tag, "build");
    }

    return { id: built.Id, digest: built.Id };
  };

  const usedImages = async () => {
    const containers = await client.json<Array<{ ImageID?: string }>>({
      method: "GET",
      path: "/containers/json",
      query: { all: true },
    });

    return new Set(
      containers.flatMap((container) => (container.ImageID === undefined ? [] : [container.ImageID])),
    );
  };

  const listImages = async (): Promise<ImageSummary[]> => {
    const [images, used] = await Promise.all([
      client.json<ListedImage[]>({ method: "GET", path: "/images/json" }),
      usedImages(),
    ]);

    return images.map((image) => ({
      id: image.Id,
      tags: (image.RepoTags ?? []).filter((tag) => tag !== NO_TAG),
      labels: image.Labels ?? {},
      inUse: used.has(image.Id),
      created: image.Created ?? 0,
    }));
  };

  const isNamed = (image: TreeImage) =>
    (image.RepoTags ?? []).some((tag) => tag !== NO_TAG) ||
    (image.RepoDigests ?? []).some((digest) => digest !== NO_DIGEST);

  const listImageTree = async (): Promise<ImageNode[]> => {
    const [images, used] = await Promise.all([
      client.json<TreeImage[]>({ method: "GET", path: "/images/json", query: { all: true } }),
      usedImages(),
    ]);

    const listedAt = Math.floor(Date.now() / 1000);

    return images.map((image) => ({
      id: image.Id,
      ...(image.ParentId === undefined || image.ParentId === "" ? {} : { parent: image.ParentId }),
      named: isNamed(image),
      inUse: used.has(image.Id),
      created: image.Created !== undefined && image.Created > 0 ? image.Created : listedAt,
    }));
  };

  const removeUntaggedImage = async (id: string) => {
    const current = await client.inspect<TreeImage>(`/images/${segment(id)}/json`);

    if (current === undefined || isNamed(current)) {
      return false;
    }

    const response = await client.call(
      { method: "DELETE", path: `/images/${segment(id)}`, query: { noprune: true } },
      [404, 409],
    );

    return response.status < 300;
  };

  const removeImage = async (reference: string) => {
    const response = await client.call(
      { method: "DELETE", path: `/images/${segment(reference)}` },
      [404, 409],
    );

    return response.status < 300;
  };

  return { pullImage, resolveImage, buildImage, listImages, removeImage, listImageTree, removeUntaggedImage };
};
