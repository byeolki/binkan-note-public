import { describe, expectTypeOf, it } from 'vitest';
import type {
  BrandHostMap,
  CuratedConfig,
  DeriveInputs,
  DeriveSite,
  DerivedSite,
  PageCheckStore,
  RawStore,
} from '@contracts/index';

describe('DeriveSite', () => {
  it('takes one inputs object that carries the brand host map', () => {
    expectTypeOf<DeriveSite>().parameters.toEqualTypeOf<[DeriveInputs]>();
    expectTypeOf<DeriveSite>().returns.toEqualTypeOf<DerivedSite>();
    expectTypeOf<DeriveInputs>().toEqualTypeOf<{
      raw: RawStore;
      pageChecks: PageCheckStore;
      curated: CuratedConfig;
      brandHosts: BrandHostMap;
    }>();
  });
});
