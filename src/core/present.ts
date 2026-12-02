import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";

/** The providers with a project marker in `dir`: the languages present in the workspace. */
export async function presentProviders(
  runtime: Pick<Runtime, "exists">,
  dir: string,
  providers: readonly LanguageProvider[],
): Promise<LanguageProvider[]> {
  const found = await Promise.all(
    providers.map(async (p) => {
      const hits = await Promise.all(p.rootMarkers.map((m) => runtime.exists(`${dir}/${m}`)));
      return hits.some(Boolean);
    }),
  );
  return providers.filter((_, i) => found[i]);
}
