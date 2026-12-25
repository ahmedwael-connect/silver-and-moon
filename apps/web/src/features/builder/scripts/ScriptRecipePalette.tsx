import type { ModelWithFieldsDto } from "@erp/shared";
import { Check, Copy, CornerDownLeft, Search } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  LUNARSCRIPT_RECIPES,
  RECIPE_CATEGORIES,
  type RecipeCategory,
  renderRecipeSource,
} from "./lunarscript-recipes";

export interface ScriptRecipePaletteProps {
  modelDetail?: ModelWithFieldsDto | undefined;
  appApiName?: string | undefined;
  modelApiName?: string | undefined;
  readOnly?: boolean | undefined;
  onInsertRecipe: (code: string, title: string) => void;
}

type CategoryFilter = "all" | RecipeCategory;

export function ScriptRecipePalette({
  modelDetail,
  appApiName,
  modelApiName,
  readOnly = false,
  onInsertRecipe,
}: ScriptRecipePaletteProps): ReactElement {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const renderedRecipes = useMemo(() => {
    const query = search.trim().toLowerCase();
    return LUNARSCRIPT_RECIPES.filter((recipe) => {
      if (category !== "all" && recipe.category !== category) {
        return false;
      }
      const title = t(recipe.titleKey).toLowerCase();
      const description = t(recipe.descriptionKey).toLowerCase();
      if (
        query &&
        !title.includes(query) &&
        !description.includes(query) &&
        !recipe.id.includes(query)
      ) {
        return false;
      }
      return true;
    }).map((recipe) => ({
      recipe,
      title: t(recipe.titleKey),
      description: t(recipe.descriptionKey),
      code: renderRecipeSource(recipe, { appApiName, modelApiName, modelDetail }),
    }));
  }, [appApiName, category, modelApiName, modelDetail, search, t]);

  const handleCopy = async (id: string, code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      toast.success(t("builder.scripts.recipes.copiedToast"));
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1500);
    } catch {
      toast.error(t("builder.scripts.recipes.copyFailedToast"));
    }
  };

  return (
    <div
      data-testid="script-recipe-palette"
      className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("builder.scripts.recipes.searchPlaceholder")}
            aria-label={t("builder.scripts.recipes.searchLabel")}
            data-testid="recipe-search-input"
            className="h-8 ps-8 text-xs"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t("builder.scripts.recipes.categoryGroupLabel")}
        >
          <Button
            type="button"
            size="sm"
            variant={category === "all" ? "default" : "outline"}
            className="h-7 px-2.5 text-xs"
            data-testid="recipe-category-all"
            onClick={() => setCategory("all")}
          >
            {t("builder.scripts.recipes.categories.all")}
          </Button>
          {RECIPE_CATEGORIES.map((cat) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={category === cat ? "default" : "outline"}
              className="h-7 px-2.5 text-xs"
              data-testid={`recipe-category-${cat}`}
              onClick={() => setCategory(cat)}
            >
              {t(`builder.scripts.recipes.categories.${cat}`)}
            </Button>
          ))}
        </div>
      </div>

      {renderedRecipes.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {t("builder.scripts.recipes.emptyState")}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {renderedRecipes.map(({ recipe, title, description, code }) => (
            <div
              key={recipe.id}
              data-testid={`recipe-card-${recipe.id}`}
              className="flex flex-col justify-between gap-2 rounded-md border border-border bg-background p-3"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-xs font-semibold text-foreground">{title}</div>
                  <Badge variant="secondary" className="text-[10px]">
                    {t(`builder.scripts.recipes.categories.${recipe.category}`)}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{description}</p>
                <div className="flex flex-wrap gap-1">
                  {recipe.recommendedTriggers.slice(0, 3).map((trig) => (
                    <Badge key={trig} variant="outline" className="text-[10px]">
                      {t(`builder.scripts.triggers.${trig}`)}
                    </Badge>
                  ))}
                </div>
                <pre
                  dir="ltr"
                  tabIndex={0}
                  className="max-h-28 overflow-auto rounded border border-border bg-muted/40 p-2 font-mono text-[11px] text-start"
                >
                  {code}
                </pre>
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  data-testid={`recipe-copy-${recipe.id}`}
                  onClick={() => void handleCopy(recipe.id, code)}
                >
                  {copiedId === recipe.id ? (
                    <Check className="me-1 h-3 w-3" aria-hidden="true" />
                  ) : (
                    <Copy className="me-1 h-3 w-3" aria-hidden="true" />
                  )}
                  {copiedId === recipe.id
                    ? t("builder.scripts.recipes.copiedButton")
                    : t("builder.scripts.recipes.copyButton")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={readOnly}
                  data-testid={`recipe-insert-${recipe.id}`}
                  onClick={() => onInsertRecipe(code, title)}
                >
                  <CornerDownLeft className="me-1 h-3 w-3" aria-hidden="true" />
                  {t("builder.scripts.recipes.insertButton")}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
