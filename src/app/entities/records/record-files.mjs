// Which image references a record's Olymp files hold, for every kind alike.
// theadoc-core doc/core.md, "Record files": the record's top-level fields
// sorted by key, `data` skipped; a field holding an image reference gives it,
// an array gives its image references in index order.

/** @param {unknown} value @returns {value is { id: string, mediaType: string }} */
export const isImageReference = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === 2 && 'id' in value && 'mediaType' in value;

/** The record's image references, in file order. @param {Record<string, any> | null | undefined} record */
export function imageReferences(record) {
  const refs = [];
  // Python's sorted() on str keys compares code points; so does this.
  for (const key of Object.keys(record ?? {}).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (key === 'data') continue;
    const value = record[key];
    if (isImageReference(value)) refs.push(value);
    else if (Array.isArray(value)) refs.push(...value.filter(isImageReference));
  }
  return refs;
}

/** @param {Record<string, any> | null | undefined} record */
export const imageIds = record => imageReferences(record).map(ref => ref.id);
