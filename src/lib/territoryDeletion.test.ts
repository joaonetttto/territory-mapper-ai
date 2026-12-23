import { describe, expect, it } from "vitest";
import { removeTerritory } from "./territoryDeletion";

describe("removeTerritory", () => {
  it("excludes territory 15 without changing the others or renumbering them", () => {
    const territories = Array.from({ length: 20 }, (_, index) => ({
      id: index + 1, number: index + 1, coords: [[index, index]], color: `color-${index}`,
    }));
    const remaining = removeTerritory(territories, 15);
    expect(remaining).toHaveLength(19);
    expect(remaining.some((territory) => territory.id === 15)).toBe(false);
    expect(remaining).toEqual(territories.filter((territory) => territory.number !== 15));
    expect(remaining.find((territory) => territory.number === 16)).toBe(territories[15]);
    expect(territories).toHaveLength(20);
  });

  it("allows deleting the last territory", () => {
    expect(removeTerritory([{ id: 15 }], 15)).toEqual([]);
  });
});