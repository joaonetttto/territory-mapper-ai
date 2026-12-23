/** Remove only the chosen territory, preserving all remaining data and numbers. */
export function removeTerritory<T extends { id: number }>(territories: T[], id: number): T[] {
  return territories.filter((territory) => territory.id !== id);
}