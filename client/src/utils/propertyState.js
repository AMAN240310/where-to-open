export function lookupKey(zoneId, transactionType = 'lease') {
  return `${zoneId}:${transactionType}`;
}

/**
 * Pure reducer-style coordinator ensuring stale or cross-tab/cross-zone
 * responses never overwrite a newer request or a different zone/tab.
 */
export function applyLookupResultIfCurrent({
  requestId,
  key,
  latestRequestIdByKey,
  result,
  error,
  prevLookups = {},
  prevErrors = {},
  prevLoading = {},
}) {
  if (latestRequestIdByKey[key] !== requestId) {
    return {
      applied: false,
      lookups: prevLookups,
      errors: prevErrors,
      loading: prevLoading,
    };
  }

  const nextLoading = { ...prevLoading, [key]: false };
  if (error) {
    return {
      applied: true,
      lookups: prevLookups,
      errors: { ...prevErrors, [key]: error },
      loading: nextLoading,
    };
  }

  const nextErrors = { ...prevErrors };
  delete nextErrors[key];

  return {
    applied: true,
    lookups: { ...prevLookups, [key]: result },
    errors: nextErrors,
    loading: nextLoading,
  };
}
