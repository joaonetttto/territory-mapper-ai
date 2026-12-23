<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep road-network polygonization and whole-block grouping in the client-safe `src/lib/blockTerritories.ts`; use deterministic cuts only when there are fewer mapped blocks than requested, disclose these cuts, and never fall back to random Voronoi generation.
- Keep the default square-like geometric generation in client-safe `src/lib/squareTerritories.ts`, independent of Overpass; preserve exact count and boundary clipping, with road lookup optional, so external outages cannot block generation.
