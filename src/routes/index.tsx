import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";

const TerritoryMap = lazy(() => import("@/components/TerritoryMap"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Territory AI — Divisão inteligente de territórios no mapa" },
      { name: "description", content: "Desenhe uma área no mapa e gere automaticamente subdivisões em territórios coloridos. Exporte em PNG ou PDF." },
      { property: "og:title", content: "Territory AI" },
      { property: "og:description", content: "Desenhe e divida territórios diretamente no mapa." },
      { property: "og:type", content: "website" },
    ],
  }),
  component: Index,
});

function Index() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) {
    return (
      <div className="grid h-screen w-screen place-items-center bg-slate-50 text-slate-500 text-sm">
        Carregando mapa…
      </div>
    );
  }
  return (
    <Suspense fallback={<div className="grid h-screen w-screen place-items-center bg-slate-50 text-slate-500 text-sm">Carregando mapa…</div>}>
      <TerritoryMap />
    </Suspense>
  );
}
