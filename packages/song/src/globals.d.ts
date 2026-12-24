/** The only two globals used here, which browsers, workers and Node all have. */
declare const crypto: {
  randomUUID(): `${string}-${string}-${string}-${string}-${string}`;
};
declare function structuredClone<T>(value: T): T;
