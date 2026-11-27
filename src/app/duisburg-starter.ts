import data from './duisburg-streets.json';
import { isStreetShape, StreetShape, Workspace } from './workspace';

interface StarterStreet extends StreetShape {
  osmWayIds: number[];
}

function isStarterStreet(item: unknown): item is StarterStreet {
  return isStreetShape(item) && 'osmWayIds' in item && Array.isArray(item.osmWayIds)
    && item.osmWayIds.length === item.sectionCount
    && item.osmWayIds.every((id) => Number.isSafeInteger(id));
}

const source: unknown[] = data;
export const DUISBURG_STARTER = source.filter(isStarterStreet);
if (DUISBURG_STARTER.length !== data.length) throw new Error('Invalid Duisburg starter street geometry.');

export function withDuisburgStarter(state: Workspace): Workspace {
  if (state.duisburgStarterLoaded) return state;
  const existing = new Set(state.streets.map(({ id }) => id));
  const newStreets = DUISBURG_STARTER.flatMap(({ osmWayIds, ...street }) =>
    existing.has(street.id) || osmWayIds.some((id) => existing.has(`way-${id}`))
      ? [] : [{ ...street, houses: null }]);
  return { ...state, streets: [...state.streets, ...newStreets], duisburgStarterLoaded: true };
}
