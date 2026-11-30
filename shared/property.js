export const PREMISES_TYPES = [
  { id: 'shop', label: 'Shop / Retail', searchTerms: ['commercial shop', 'retail shop', 'showroom'] },
  { id: 'office', label: 'Office', searchTerms: ['office space', 'commercial office'] },
  { id: 'clinic', label: 'Clinic Space', searchTerms: ['clinic space', 'medical commercial space', 'commercial shop'] },
  { id: 'production', label: 'Production Unit', searchTerms: ['industrial shed', 'commercial kitchen', 'production unit'] },
  { id: 'warehouse', label: 'Warehouse', searchTerms: ['warehouse', 'godown', 'storage space'] },
  { id: 'custom', label: 'Custom', searchTerms: [] },
];

export const FLOOR_PREFERENCES = [
  { id: 'any', label: 'Any floor' },
  { id: 'ground', label: 'Ground floor' },
  { id: 'upper', label: 'Upper floor (1st+)' },
  { id: 'basement', label: 'Basement' },
];

export const AREA_BASES = [
  { id: 'any', label: 'Any basis' },
  { id: 'carpet', label: 'Carpet area' },
  { id: 'super_built_up', label: 'Super built-up' },
];

/**
 * Suggests editable premises type, target area, and quick options from a business category.
 */
export function suggestPremisesDefaults(businessType = '') {
  const b = String(businessType || '').toLowerCase();

  if (/(dentist|clinic|diagnostic|physio|vet|medical|pathology)/.test(b)) {
    return {
      premisesType: 'clinic',
      customLabel: '',
      targetAreaSqft: 750,
      floorPreference: 'ground',
      suggestedOptions: ['clinic', 'shop', 'office', 'custom'],
    };
  }
  if (/(warehouse|godown|logistics|fulfillment|dark store|distributor|wholesale)/.test(b)) {
    return {
      premisesType: 'warehouse',
      customLabel: '',
      targetAreaSqft: 1600,
      floorPreference: 'ground',
      suggestedOptions: ['warehouse', 'production', 'shop', 'custom'],
    };
  }
  if (/(bakery|cloud kitchen|central kitchen|manufactur|workshop|factory|production|roastery)/.test(b)) {
    return {
      premisesType: 'production',
      customLabel: '',
      targetAreaSqft: 900,
      floorPreference: 'ground',
      suggestedOptions: ['production', 'warehouse', 'shop', 'custom'],
    };
  }
  if (/(office|coworking|agency|consult|studio|coaching|tuition|salon)/.test(b)) {
    return {
      premisesType: 'office',
      customLabel: '',
      targetAreaSqft: 1000,
      floorPreference: 'any',
      suggestedOptions: ['office', 'shop', 'clinic', 'custom'],
    };
  }
  if (/(gym|fitness)/.test(b)) {
    return {
      premisesType: 'shop',
      customLabel: '',
      targetAreaSqft: 2000,
      floorPreference: 'any',
      suggestedOptions: ['shop', 'office', 'warehouse', 'custom'],
    };
  }
  if (/(pharmacy|chemist)/.test(b)) {
    return {
      premisesType: 'shop',
      customLabel: '',
      targetAreaSqft: 400,
      floorPreference: 'ground',
      suggestedOptions: ['shop', 'clinic', 'custom'],
    };
  }
  if (/(restaurant|dining)/.test(b)) {
    return {
      premisesType: 'shop',
      customLabel: '',
      targetAreaSqft: 1100,
      floorPreference: 'ground',
      suggestedOptions: ['shop', 'production', 'office', 'custom'],
    };
  }

  return {
    premisesType: 'shop',
    customLabel: '',
    targetAreaSqft: 600,
    floorPreference: 'ground',
    suggestedOptions: ['shop', 'office', 'clinic', 'production', 'warehouse', 'custom'],
  };
}

export function getSizeBand(areaSqft) {
  const area = Number(areaSqft) || 0;
  if (area <= 400) return 'compact_<=400';
  if (area <= 800) return 'small_401_800';
  if (area <= 1500) return 'medium_801_1500';
  if (area <= 3000) return 'large_1501_3000';
  return 'xl_>3000';
}
