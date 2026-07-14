import type {
  BookmarkSaveDestination,
  BookmarkSaveIntent
} from "./canonicalTree";

export type ProviderWebSuggestionSaveDestination = Extract<
  BookmarkSaveDestination,
  { type: "category-folder" }
>;

export type SaveProviderWebSuggestionOperation = Readonly<{
  type: "save-web-suggestion";
  title: string;
  url: string;
  destination: ProviderWebSuggestionSaveDestination;
}>;

export function providerWebSuggestionSaveToBookmarkIntent(
  operation: SaveProviderWebSuggestionOperation
): BookmarkSaveIntent {
  return {
    type: "save-bookmark",
    title: operation.title,
    url: operation.url,
    destination: operation.destination
  };
}
