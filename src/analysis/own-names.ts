/**
 * The names that count as one brand when an earlier answer is searched for any trace of it: the
 * keeper's name and API aliases, every name GenRank's answers gave an id merged into the keeper,
 * and the keeper ids of other entities that carry the same name. Built from the answers' own
 * entity lists, since a merged-away id has no other record of its name.
 */
import type { EntityId } from '@contracts/types.ts';
import type { OwnNames } from './brand-starts.ts';
import { aliasTerms, brandTerms, normalizeForMatch } from './mention.ts';
import type { QuestionWeeks } from './missing.ts';

export interface OwnNamesInputs {
  questions: readonly QuestionWeeks[];
  keeperOf: (id: EntityId) => EntityId;
  /** The keeper's shown name. */
  nameOf: (id: EntityId) => string;
  aliasesOf: (id: EntityId) => readonly string[];
}

/** The name and the name without a parenthetical qualifier, as matcher strings. */
function nameKeys(name: string): string[] {
  return aliasTerms({ name })
    .map(normalizeForMatch)
    .filter((key) => key !== '');
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  map.set(key, (map.get(key) ?? new Set<V>()).add(value));
}

/** A lookup from keeper id to its `OwnNames`, memoized per id. */
export function ownNamesLookup(inputs: OwnNamesInputs): (entityId: EntityId) => OwnNames {
  const namesByKeeper = new Map<EntityId, Set<string>>();
  const keepersByName = new Map<string, Set<EntityId>>();
  for (const question of inputs.questions) {
    for (const week of question.weeks.values()) {
      for (const answer of week?.values() ?? []) {
        if (answer.state !== 'answered') continue;
        for (const entity of answer.response.entities ?? []) {
          const keeper = inputs.keeperOf(entity.id);
          addTo(namesByKeeper, keeper, entity.name);
          for (const key of nameKeys(entity.name)) addTo(keepersByName, key, keeper);
        }
      }
    }
  }
  const memo = new Map<EntityId, OwnNames>();
  return (entityId) => {
    const known = memo.get(entityId);
    if (known !== undefined) return known;
    const name = inputs.nameOf(entityId);
    const names = [name, ...(namesByKeeper.get(entityId) ?? [])];
    const listIds = new Set<EntityId>([entityId]);
    for (const key of names.flatMap(nameKeys)) {
      for (const id of keepersByName.get(key) ?? []) listIds.add(id);
    }
    const own: OwnNames = {
      terms: brandTerms({
        id: entityId,
        name,
        aliases: [...inputs.aliasesOf(entityId), ...names.filter((other) => other !== name)],
      }),
      listIds,
    };
    memo.set(entityId, own);
    return own;
  };
}
