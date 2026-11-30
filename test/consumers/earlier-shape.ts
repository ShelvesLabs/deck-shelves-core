// An integration in the shape of the earlier contract, written without the package's types: no
// range, and a mount that registers a filter type, a sort option and app metadata.
export function earlierShape(ran: string[]): unknown {
  return {
    name: "earlier-shape",
    onMount(api: Record<string, (descriptor: unknown) => unknown>) {
      ran.push("mount");
      api.registerFilterType?.({ id: "old.filter", evaluate: () => true });
      api.registerSortOption?.({ id: "old.sort", compare: () => 0 });
      api.registerMetadataProvider?.({ id: "old.meta", resolve: () => ({}) });
    },
  };
}
