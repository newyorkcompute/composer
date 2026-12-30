/**
 * Works out `read` once for each object. For parts of a song: an edit makes new objects for what it
 * changes and keeps all others, so only the changed parts are read again.
 */
export function rememberByObject<T extends object, R>(read: (value: T) => R): (value: T) => R {
  const results = new WeakMap<T, R>();
  return (value) => {
    if (!results.has(value)) results.set(value, read(value));
    return results.get(value)!;
  };
}
