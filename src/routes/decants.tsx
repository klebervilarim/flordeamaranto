import { createFileRoute } from "@tanstack/react-router";
import { CatalogPage } from "@/components/product/CatalogPage";

export const Route = createFileRoute("/decants")({
  head: () => ({
    meta: [
      { title: "Decants de Perfumes Árabes — 3ml, 5ml e 10ml | Flor de Amaranto" },
      {
        name: "description",
        content: "Experimente perfumes árabes em decants de 3ml, 5ml e 10ml antes de levar o frasco.",
      },
      { property: "og:title", content: "Decants | Flor de Amaranto" },
      { property: "og:description", content: "Decants de perfumes árabes em 3ml, 5ml e 10ml." },
      { property: "og:url", content: "/decants" },
    ],
    links: [{ rel: "canonical", href: "/decants" }],
  }),
  component: () => (
    <CatalogPage
      title="Decants"
      subtitle="Experimente suas fragrâncias favoritas em 3ml, 5ml ou 10ml."
      base={{ productTypes: ["decant"], withPhotos: true }}
      showDecants
      facets={["genders", "families", "brandSlugs"]}
    />
  ),
});
